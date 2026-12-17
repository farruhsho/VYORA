import { createHash, createHmac, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/** R2 needs this much for every part but the last, as S3 does. */
const MIN_PART_BYTES = 5 * 1024 * 1024;
const REGION = 'auto';

interface StoredObject {
  body: Buffer;
  contentType: string;
  cacheControl: string | null;
  etag: string;
}
interface OpenUpload {
  bucket: string;
  key: string;
  contentType: string;
  parts: Map<number, { body: Buffer; etag: string }>;
}
export interface S3Request {
  method: string;
  bucket: string;
  key: string;
  operation: string;
  isPresigned: boolean;
}

const etagOf = (body: Buffer) => `"${createHash('md5').update(body).digest('hex')}"`;
const hmac = (key: Buffer | string, text: string) => createHmac('sha256', key).update(text).digest();
const sha256Hex = (text: string) => createHash('sha256').update(text).digest('hex');
/** The encoding of SigV4: RFC 3986 unreserved characters stay, everything else is %XX. */
const encode = (text: string) =>
  encodeURIComponent(text).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
const xml = (root: string, body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><${root}>${body}</${root}>`;

/**
 * An S3 server on this machine with the calls that the R2 driver makes, in memory. It checks every signature as R2
 * does, both of the driver's own requests and of the signed addresses that a browser uses, so a part of another length
 * or after its time is refused. Nothing leaves the machine.
 */
export class FakeS3 {
  readonly requests: S3Request[] = [];
  private readonly objects = new Map<string, StoredObject>();
  private readonly uploads = new Map<string, OpenUpload>();

  private constructor(
    private readonly server: Server,
    readonly url: string,
    private readonly credentials: { accessKeyId: string; secretAccessKey: string },
  ) {}

  static async start(credentials: { accessKeyId: string; secretAccessKey: string }): Promise<FakeS3> {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const fake = new FakeS3(server, `http://127.0.0.1:${port}`, credentials);
    server.on('request', (req: IncomingMessage, res: ServerResponse) => {
      fake.handle(req, res).catch((error: unknown) => {
        if (!res.headersSent) fake.error(res, 500, 'InternalError', String(error));
        else res.destroy();
      });
    });
    return fake;
  }

  close(): Promise<void> {
    return new Promise((resolve) => {
      this.server.closeAllConnections();
      this.server.close(() => resolve());
    });
  }

  /** Content of an object, or null. */
  object(bucket: string, key: string): Buffer | null {
    return this.objects.get(`${bucket}/${key}`)?.body ?? null;
  }

  keys(bucket: string): string[] {
    return [...this.objects.keys()]
      .filter((name) => name.startsWith(`${bucket}/`))
      .map((name) => name.slice(bucket.length + 1));
  }

  openUploads(): number {
    return this.uploads.size;
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url!, this.url);
    const [bucket = '', ...rest] = url.pathname.slice(1).split('/').map(decodeURIComponent);
    const key = rest.join('/');
    const query = url.searchParams;
    const body = await read(req);
    const method = req.method!;
    const operation = operationOf(method, key, query, req.headers);
    const isPresigned = query.has('X-Amz-Signature');
    this.requests.push({ method, bucket, key, operation, isPresigned });

    const refusal = this.verify(req, url, body);
    if (refusal !== null) return this.error(res, 403, refusal.code, refusal.message);

    const name = `${bucket}/${key}`;
    const uploadId = query.get('uploadId');
    const upload = uploadId === null ? undefined : this.uploads.get(uploadId);
    switch (operation) {
      case 'HeadBucket':
        return void res.writeHead(200).end();
      case 'CreateMultipartUpload': {
        const id = randomUUID();
        const contentType = req.headers['content-type'] ?? 'application/octet-stream';
        this.uploads.set(id, { bucket, key, contentType, parts: new Map() });
        return this.xml(
          res,
          xml(
            'InitiateMultipartUploadResult',
            `<Bucket>${bucket}</Bucket><Key>${key}</Key><UploadId>${id}</UploadId>`,
          ),
        );
      }
      case 'UploadPart': {
        if (!upload || upload.bucket !== bucket || upload.key !== key)
          return this.error(res, 404, 'NoSuchUpload', 'The upload does not exist');
        const etag = etagOf(body);
        upload.parts.set(Number(query.get('partNumber')), { body, etag });
        return void res.writeHead(200, { ETag: etag }).end();
      }
      case 'ListParts': {
        if (!upload) return this.error(res, 404, 'NoSuchUpload', 'The upload does not exist');
        const parts = [...upload.parts.entries()]
          .sort(([a], [b]) => a - b)
          .map(
            ([number, part]) =>
              `<Part><PartNumber>${number}</PartNumber><ETag>${part.etag}</ETag><Size>${part.body.length}</Size></Part>`,
          )
          .join('');
        return this.xml(
          res,
          xml(
            'ListPartsResult',
            `<Bucket>${bucket}</Bucket><Key>${key}</Key><UploadId>${uploadId}</UploadId><IsTruncated>false</IsTruncated>${parts}`,
          ),
        );
      }
      case 'CompleteMultipartUpload': {
        if (!upload) return this.error(res, 404, 'NoSuchUpload', 'The upload does not exist');
        // The fields of a part come in any order.
        const chosen = [...body.toString('utf8').matchAll(/<Part>(.*?)<\/Part>/gs)].map(([, part]) => ({
          number: Number(/<PartNumber>(\d+)<\/PartNumber>/.exec(part!)?.[1]),
          etag: (/<ETag>([^<]+)<\/ETag>/.exec(part!)?.[1] ?? '').replace(/&quot;/g, '"'),
        }));
        if (chosen.length === 0) return this.error(res, 400, 'MalformedXML', 'No parts were given');
        const contents: Buffer[] = [];
        for (const [index, { number, etag }] of chosen.entries()) {
          const part = upload.parts.get(number);
          if (!part || part.etag !== etag)
            return this.error(res, 400, 'InvalidPart', `Part ${number} is not stored`);
          if (index > 0 && number <= chosen[index - 1]!.number)
            return this.error(res, 400, 'InvalidPartOrder', 'Parts must be in ascending order');
          if (index < chosen.length - 1 && part.body.length < MIN_PART_BYTES)
            return this.error(res, 400, 'EntityTooSmall', `Part ${number} is too small`);
          contents.push(part.body);
        }
        const joined = Buffer.concat(contents);
        this.objects.set(name, {
          body: joined,
          contentType: upload.contentType,
          cacheControl: null,
          etag: etagOf(joined),
        });
        this.uploads.delete(uploadId!);
        return this.xml(
          res,
          xml(
            'CompleteMultipartUploadResult',
            `<Bucket>${bucket}</Bucket><Key>${key}</Key><ETag>${etagOf(joined)}</ETag>`,
          ),
        );
      }
      case 'AbortMultipartUpload':
        if (!upload) return this.error(res, 404, 'NoSuchUpload', 'The upload does not exist');
        this.uploads.delete(uploadId!);
        return void res.writeHead(204).end();
      case 'CopyObject': {
        const source = decodeURIComponent(String(req.headers['x-amz-copy-source'])).replace(/^\//, '');
        const found = this.objects.get(source);
        if (!found) return this.error(res, 404, 'NoSuchKey', 'The source does not exist');
        this.objects.set(name, { ...found });
        return this.xml(res, xml('CopyObjectResult', `<ETag>${found.etag}</ETag>`));
      }
      case 'PutObject': {
        const etag = etagOf(body);
        this.objects.set(name, {
          body,
          contentType: req.headers['content-type'] ?? 'application/octet-stream',
          cacheControl: req.headers['cache-control'] ?? null,
          etag,
        });
        return void res.writeHead(200, { ETag: etag }).end();
      }
      case 'GetObject':
      case 'HeadObject': {
        const found = this.objects.get(name);
        if (!found) {
          if (operation === 'HeadObject') return void res.writeHead(404).end();
          return this.error(res, 404, 'NoSuchKey', 'The object does not exist');
        }
        const size = found.body.length;
        const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
        const start = range ? Number(range[1]) : 0;
        const end = range && range[2] !== '' ? Math.min(Number(range[2]), size - 1) : size - 1;
        const headers: Record<string, string> = {
          'Content-Type': found.contentType,
          'Content-Length': String(end - start + 1),
          ETag: found.etag,
          ...(found.cacheControl ? { 'Cache-Control': found.cacheControl } : {}),
          ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
        };
        const disposition = query.get('response-content-disposition');
        if (disposition !== null) headers['Content-Disposition'] = disposition;
        res.writeHead(range ? 206 : 200, headers);
        return void res.end(operation === 'GetObject' ? found.body.subarray(start, end + 1) : undefined);
      }
      case 'DeleteObject':
        this.objects.delete(name);
        return void res.writeHead(204).end();
      default:
        return this.error(res, 501, 'NotImplemented', `${method} ${url.pathname}${url.search}`);
    }
  }

  /** AWS Signature Version 4, in the Authorization header or in the address. Null when it is right. */
  private verify(req: IncomingMessage, url: URL, body: Buffer): { code: string; message: string } | null {
    const query = url.searchParams;
    const header =
      /^AWS4-HMAC-SHA256 Credential=([^,]+), ?SignedHeaders=([^,]+), ?Signature=([0-9a-f]+)$/.exec(
        req.headers.authorization ?? '',
      );
    const isPresigned = query.has('X-Amz-Signature');
    if (!header && !isPresigned) return { code: 'AccessDenied', message: 'No signature' };
    const credential = header?.[1] ?? query.get('X-Amz-Credential') ?? '';
    const signedHeaders = (header?.[2] ?? query.get('X-Amz-SignedHeaders') ?? '').split(';');
    const signature = header?.[3] ?? query.get('X-Amz-Signature') ?? '';
    const amzDate = (isPresigned ? query.get('X-Amz-Date') : req.headers['x-amz-date']) ?? '';
    const [accessKeyId, ...scopeParts] = credential.split('/');
    const scope = scopeParts.join('/');
    if (accessKeyId !== this.credentials.accessKeyId)
      return { code: 'InvalidAccessKeyId', message: 'Unknown key' };
    if (scope !== `${String(amzDate).slice(0, 8)}/${REGION}/s3/aws4_request`)
      return { code: 'AuthorizationQueryParametersError', message: `Wrong scope ${scope}` };

    const signedAt = Date.parse(
      String(amzDate).replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z'),
    );
    if (isPresigned && Date.now() > signedAt + Number(query.get('X-Amz-Expires')) * 1000)
      return { code: 'AccessDenied', message: 'Request has expired' };

    let payloadHash = 'UNSIGNED-PAYLOAD';
    if (!isPresigned) {
      payloadHash = String(req.headers['x-amz-content-sha256'] ?? '');
      if (
        payloadHash !== 'UNSIGNED-PAYLOAD' &&
        payloadHash !== createHash('sha256').update(body).digest('hex')
      )
        return { code: 'XAmzContentSHA256Mismatch', message: 'The content is not the signed one' };
    }
    const canonicalQuery = [...query.entries()]
      .filter(([name]) => name !== 'X-Amz-Signature')
      .map(([name, value]) => [encode(name), encode(value)] as const)
      .sort(([a, av], [b, bv]) => (a === b ? (av < bv ? -1 : 1) : a < b ? -1 : 1))
      .map(([name, value]) => `${name}=${value}`)
      .join('&');
    const canonicalHeaders = signedHeaders
      .map((name) => {
        const value = name === 'content-length' ? String(body.length) : req.headers[name];
        return `${name}:${String(value ?? '')
          .trim()
          .replace(/\s+/g, ' ')}\n`;
      })
      .join('');
    const canonical = [
      req.method,
      url.pathname,
      canonicalQuery,
      canonicalHeaders,
      signedHeaders.join(';'),
      payloadHash,
    ].join('\n');
    const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonical)].join('\n');
    const date = String(amzDate).slice(0, 8);
    const key = hmac(
      hmac(hmac(hmac(`AWS4${this.credentials.secretAccessKey}`, date), REGION), 's3'),
      'aws4_request',
    );
    return hmac(key, toSign).toString('hex') === signature
      ? null
      : { code: 'SignatureDoesNotMatch', message: 'The signature does not match' };
  }

  private xml(res: ServerResponse, text: string): void {
    res.writeHead(200, { 'Content-Type': 'application/xml' }).end(text);
  }

  private error(res: ServerResponse, status: number, code: string, message: string): void {
    res
      .writeHead(status, { 'Content-Type': 'application/xml' })
      .end(xml('Error', `<Code>${code}</Code><Message>${message}</Message>`));
  }
}

async function read(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

function operationOf(
  method: string,
  key: string,
  query: URLSearchParams,
  headers: IncomingMessage['headers'],
): string {
  if (key === '') return method === 'HEAD' ? 'HeadBucket' : 'Unknown';
  const hasUpload = query.has('uploadId');
  switch (method) {
    case 'POST':
      return query.has('uploads')
        ? 'CreateMultipartUpload'
        : hasUpload
          ? 'CompleteMultipartUpload'
          : 'Unknown';
    case 'PUT':
      if (hasUpload) return 'UploadPart';
      return headers['x-amz-copy-source'] ? 'CopyObject' : 'PutObject';
    case 'GET':
      return hasUpload ? 'ListParts' : 'GetObject';
    case 'HEAD':
      return 'HeadObject';
    case 'DELETE':
      return hasUpload ? 'AbortMultipartUpload' : 'DeleteObject';
    default:
      return 'Unknown';
  }
}

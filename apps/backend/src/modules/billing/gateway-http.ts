import { Injectable } from '@nestjs/common';

export interface GatewayAnswer {
  status: number;
  body: string;
}

/** Thrown when the bank did not answer: the request may or may not have reached it. */
export class GatewayUnreachableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'GatewayUnreachableError';
  }
}

/** The bank answered with a clear refusal. */
export class GatewayRefusedError extends Error {
  constructor(
    readonly providerCode: string | null,
    message: string,
  ) {
    super(message);
    this.name = 'GatewayRefusedError';
  }
}

/**
 * Form posts to the API of a bank gateway. The addresses are fixed in the adapters, never taken from a request, so the
 * SSRF guard of the kernel is not needed here. Tests replace this class with their fake bank.
 */
@Injectable()
export class GatewayHttp {
  async postForm(url: string, fields: readonly (readonly [string, string])[], timeoutMs: number): Promise<GatewayAnswer> {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/xml' },
        body: new URLSearchParams(fields.map(([name, value]): [string, string] => [name, value])).toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      return { status: response.status, body: await response.text() };
    } catch (error) {
      throw new GatewayUnreachableError(`No answer from ${new URL(url).host}`, { cause: error });
    }
  }
}

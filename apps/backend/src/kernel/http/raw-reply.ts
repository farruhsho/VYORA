/**
 * An answer that is not the JSON of the contract: some payment gateways expect plain text or XML. Only webhook handlers
 * return it.
 */
export class RawReply {
  constructor(
    readonly contentType: string,
    readonly body: string | Buffer,
    readonly status = 200,
  ) {}
}

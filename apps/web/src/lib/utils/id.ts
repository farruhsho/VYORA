/** A random UUID, also on plain http, where browsers have no `crypto.randomUUID`: a phone in the local network. */
export { newIdempotencyKey as newId } from '@platform/contracts/dist/client';

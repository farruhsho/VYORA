import { useSyncExternalStore } from 'react';

/**
 * True when the page came over plain http from another machine, for example http://192.168.1.5:3000 on the home network.
 * Everything typed there crosses the network unencrypted. Browsers treat the addresses of the machine itself as safe.
 */
export function isUnencryptedAddress({
  protocol,
  hostname,
}: Pick<Location, 'protocol' | 'hostname'>): boolean {
  if (protocol !== 'http:') return false;
  return !(
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]'
  );
}

const never = () => () => {};

/** The address of this page when it is not encrypted, else null. Null on the server, so the first HTML never differs. */
export const useUnencryptedAddress = (): string | null =>
  useSyncExternalStore(
    never,
    () => (isUnencryptedAddress(window.location) ? window.location.origin : null),
    () => null,
  );

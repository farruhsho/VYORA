import { Injectable } from '@nestjs/common';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { AppConfig } from '../../config/app-config.service';

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export interface SealedSecret {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
  keyVersion: number;
}

/** Namespace of `derivedId`. Never change it: the ids of existing jobs and rows come from it. */
const ID_NAMESPACE = Buffer.from('6f0c9e5a7b214d3c9a5e1f2d3c4b5a69', 'hex');

/** Purposes of keys that are derived from JWT_ACCESS_SECRET, so no purpose can be used in place of another. */
export type DerivedKeyPurpose =
  | 'csrf'
  | 'sign-in-ticket'
  | 'email-link'
  | 'account-key'
  | 'refresh-token'
  | 'recovery-code'
  | 'storage-link';

@Injectable()
export class CryptoService {
  private readonly masterKeys: ReadonlyMap<number, Buffer>;
  private readonly currentKeyVersion: number;
  private readonly derivedKeys = new Map<DerivedKeyPurpose, Buffer>();

  constructor(private readonly config: AppConfig) {
    this.currentKeyVersion = config.get('CREDENTIALS_MASTER_KEY_VERSION');
    const keys = new Map([
      [this.currentKeyVersion, Buffer.from(config.get('CREDENTIALS_MASTER_KEY'), 'base64')],
    ]);
    const previous = config.get('CREDENTIALS_MASTER_KEY_PREVIOUS');
    if (previous) keys.set(this.currentKeyVersion - 1, Buffer.from(previous, 'base64'));
    this.masterKeys = keys;
  }

  /** AES-256-GCM with the master key. `aad` binds the secret to its place, so a row cannot be moved to another one. */
  seal(plaintext: string, aad: string): SealedSecret {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.masterKey(this.currentKeyVersion), iv);
    cipher.setAAD(Buffer.from(aad, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return { ciphertext, iv, authTag: cipher.getAuthTag(), keyVersion: this.currentKeyVersion };
  }

  open(secret: SealedSecret, aad: string): string {
    const decipher = createDecipheriv('aes-256-gcm', this.masterKey(secret.keyVersion), secret.iv);
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(secret.authTag);
    return Buffer.concat([decipher.update(secret.ciphertext), decipher.final()]).toString('utf8');
  }

  sha256Hex(value: string | Buffer): string {
    return createHash('sha256').update(value).digest('hex');
  }

  /** For opaque random tokens. They have 256 bits, so a fast hash is enough. */
  hashToken(token: string): string {
    return this.sha256Hex(token);
  }

  hashIp(ip: string): string {
    return createHmac('sha256', this.config.get('IP_HASH_SECRET')).update(normalizeIp(ip)).digest('hex');
  }

  /** HMAC-SHA256 with a key that belongs to one purpose. */
  mac(purpose: DerivedKeyPurpose, value: string): Buffer {
    return createHmac('sha256', this.derivedKey(purpose)).update(value).digest();
  }

  randomToken(bytes = 32): string {
    return randomBytes(bytes).toString('base64url');
  }

  /** For codes that people type: 32 letters and digits without 0, 1, I and O. Five bits per character. */
  randomCode(length: number): string {
    return Array.from(randomBytes(length), (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
  }

  /** Constant time for values of equal length; a different length is simply not equal. */
  safeEqual(a: string, b: string): boolean {
    const left = Buffer.from(a, 'utf8');
    const right = Buffer.from(b, 'utf8');
    return left.length === right.length && timingSafeEqual(left, right);
  }

  /** UUIDv7: sorted by time, so index pages stay together. */
  newId(): string {
    const bytes = randomBytes(16);
    bytes.writeUIntBE(Date.now(), 0, 6);
    bytes[6] = (bytes[6]! & 0x0f) | 0x70;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    return formatUuid(bytes);
  }

  /** UUIDv5 in our namespace: the same key always gives the same id. */
  derivedId(key: string): string {
    const bytes = createHash('sha1').update(ID_NAMESPACE).update(key, 'utf8').digest().subarray(0, 16);
    bytes[6] = (bytes[6]! & 0x0f) | 0x50;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    return formatUuid(bytes);
  }

  private derivedKey(purpose: DerivedKeyPurpose): Buffer {
    let key = this.derivedKeys.get(purpose);
    if (!key) {
      key = Buffer.from(
        hkdfSync('sha256', this.config.get('JWT_ACCESS_SECRET'), '', `platform:${purpose}`, 32),
      );
      this.derivedKeys.set(purpose, key);
    }
    return key;
  }

  private masterKey(version: number): Buffer {
    const key = this.masterKeys.get(version);
    if (!key) throw new Error(`No master key with version ${version}. Set CREDENTIALS_MASTER_KEY_PREVIOUS`);
    return key;
  }
}

function formatUuid(bytes: Buffer): string {
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** IPv4-mapped addresses count as IPv4; IPv6 counts per /64, because one client owns the whole network. */
export function normalizeIp(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1]!;
  if (!ip.includes(':')) return ip;
  const [head = '', tail] = ip.toLowerCase().split('%')[0]!.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups =
    tail === undefined
      ? left
      : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':')}::/64`;
}

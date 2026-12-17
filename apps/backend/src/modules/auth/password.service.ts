import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import { AppError } from '../../common/errors/app-error';
import { isCommonPassword } from './common-passwords';

/** OWASP Password Storage Cheat Sheet: Argon2id with 19 MiB, 2 iterations, 1 lane. */
const OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class PasswordService {
  private dummy: Promise<string> | null = null;

  hash(password: string): Promise<string> {
    return argon2.hash(password.normalize('NFKC'), OPTIONS);
  }

  /** Takes the same time when there is no hash, so the answer does not tell whether an account exists. */
  async verify(hash: string | null, password: string): Promise<boolean> {
    this.dummy ??= this.hash('no account has this password');
    const matches = await argon2.verify(hash ?? (await this.dummy), password.normalize('NFKC'));
    return hash !== null && matches;
  }

  needsRehash(hash: string): boolean {
    return argon2.needsRehash(hash, OPTIONS);
  }

  /** Length is checked by the contract. Throws PASSWORD_REJECTED. */
  requireAcceptable(password: string, email: string | null): void {
    const value = password.toLowerCase();
    if (isCommonPassword(password)) throw new AppError('PASSWORD_REJECTED', { reason: 'TOO_COMMON' });
    const address = email?.toLowerCase() ?? '';
    const name = address.split('@')[0]!;
    if (address && (value.includes(address) || (name.length >= 4 && value.includes(name)))) {
      throw new AppError('PASSWORD_REJECTED', { reason: 'CONTAINS_EMAIL' });
    }
  }
}

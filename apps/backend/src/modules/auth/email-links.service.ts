import { LAUNCH_LOCALES } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { EmailToken, EmailTokenPurpose } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { HOUR, MINUTE, addMs } from '../../kernel/util/time';

type LinkPurpose = Exclude<EmailTokenPurpose, 'ACCOUNT_RESTORE'>;

/** AUTH-001, AUTH-005 */
const TTL_MS: Record<LinkPurpose, number> = {
  VERIFY_EMAIL: 24 * HOUR,
  EMAIL_CHANGE: 24 * HOUR,
  PASSWORD_RESET: 30 * MINUTE,
};
/** Pages of the web app; the mobile apps open the same addresses (NAVIGATION section 3). */
const PAGES: Record<LinkPurpose, string> = {
  VERIFY_EMAIL: 'verify-email?token=',
  // The same page, but it has to call POST /me/email/confirm.
  EMAIL_CHANGE: 'verify-email?purpose=email-change&token=',
  PASSWORD_RESET: 'reset-password?token=',
};

/**
 * Links in mails. The token is `id.HMAC(id)`, so the mail job can build the link again from the id in the queue, and no
 * usable token is ever stored: the database has only its hash.
 */
@Injectable()
export class EmailLinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly context: ContextService,
  ) {}

  /** A newer link of the same purpose replaces the older ones. */
  async create(
    tx: Tx,
    userId: string,
    purpose: LinkPurpose,
    targetEmail: string,
  ): Promise<{ emailTokenId: string }> {
    const now = this.clock.now();
    await tx.emailToken.updateMany({
      where: { userId, purpose, consumedAt: null, invalidatedAt: null },
      data: { invalidatedAt: now },
    });
    const id = this.crypto.newId();
    await tx.emailToken.create({
      data: {
        id,
        userId,
        purpose,
        tokenHash: this.crypto.hashToken(this.tokenOf(id)),
        targetEmail,
        expiresAt: addMs(now, TTL_MS[purpose]),
        requestIpHash: this.context.get().ipHash,
        createdAt: now,
      },
    });
    return { emailTokenId: id };
  }

  /** Uses the link up. Throws LINK_INVALID for an unknown, used, replaced or expired one, without saying which. */
  async consume(tx: Tx, token: string, purpose: LinkPurpose): Promise<EmailToken> {
    const now = this.clock.now();
    const tokenHash = this.crypto.hashToken(token);
    const { count } = await tx.emailToken.updateMany({
      where: { tokenHash, purpose, consumedAt: null, invalidatedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });
    if (count === 0) throw new AppError('LINK_INVALID');
    return tx.emailToken.findUniqueOrThrow({ where: { tokenHash } });
  }

  /** The link for a mail, or null when it would not work any more. */
  async urlOf(emailTokenId: string, locale: string): Promise<string | null> {
    const row = await this.prisma.emailToken.findUnique({ where: { id: emailTokenId } });
    if (!row || row.consumedAt || row.invalidatedAt || row.expiresAt <= this.clock.now()) return null;
    if (row.purpose === 'ACCOUNT_RESTORE') return null;
    return this.pageUrl(locale, `${PAGES[row.purpose]}${this.tokenOf(row.id)}`);
  }

  pageUrl(locale: string, page: string): string {
    const segment = LAUNCH_LOCALES.find(({ code }) => code === locale)?.urlSegment ?? 'en';
    return `${this.config.get('PUBLIC_WEB_URL')}/${segment}/${page}`;
  }

  private tokenOf(id: string): string {
    return `${id}.${this.crypto.mac('email-link', id).toString('base64url')}`;
  }
}

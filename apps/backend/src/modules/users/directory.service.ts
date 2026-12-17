import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { UserDirectoryPort, UserRef } from '../../kernel/ports/ports';

/** Names of accounts for lists. Never contact data. */
@Injectable()
export class DirectoryService implements UserDirectoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async refs(userIds: readonly string[]): Promise<Map<string, UserRef>> {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return new Map();
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, isTestAccount: true, profile: { select: { displayName: true } } },
    });
    return new Map(
      users.map(({ id, isTestAccount, profile }) => [
        id,
        // A deleted account has no profile any more.
        { id, isTestAccount, displayName: profile?.displayName ?? `#${id.slice(-8)}` },
      ]),
    );
  }
}

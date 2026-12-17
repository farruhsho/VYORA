import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { Actor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import { UsersService } from '../users/users.service';
import type { ViewerContext } from '../users/users.types';
import { sameLanguage, unavailableBecause } from './audience';
import { CatalogIndex } from './catalog-index.service';
import type { SeriesView } from '../catalog/catalog.types';

/** The person behind a request, and the language of the texts they get. */
export interface DiscoveryViewer extends ViewerContext {
  locale: string;
}

@Injectable()
export class Viewers {
  constructor(
    private readonly context: ContextService,
    private readonly users: UsersService,
    private readonly index: CatalogIndex,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * A page without credentials is rendered once for everybody, so it shows what a guest may see anywhere: no country, and
   * the language of the page instead of the languages of a person.
   */
  async current(locale?: string): Promise<DiscoveryViewer> {
    const { actor, countryCode } = this.context.get();
    const isShared = actor.kind === 'anonymous';
    const viewer = await this.users.viewerContext(actor, isShared ? null : countryCode);
    const textLocale = locale === undefined ? viewer.uiLocale : await this.known(locale, viewer.uiLocale);
    return {
      ...viewer,
      locale: textLocale,
      contentLanguages: isShared ? [textLocale] : viewer.contentLanguages,
    };
  }

  /** The titles this person may see where they are. */
  async visible(viewer: DiscoveryViewer): Promise<SeriesView[]> {
    return (await this.index.series(viewer.locale)).filter(
      (view) => unavailableBecause(view, viewer) === null,
    );
  }

  /** BR-909. Guests have no such setting. Belongs into `ViewerContext`, which does not carry it yet. */
  async wantsPersonalFeed(actor: Actor): Promise<boolean> {
    if (actor.kind !== 'user') return true;
    const profile = await this.prisma.profile.findUnique({
      where: { userId: actor.userId },
      select: { nonPersonalizedFeed: true },
    });
    return !profile?.nonPersonalizedFeed;
  }

  /** Each language has its own copy of the catalog in memory, so a made-up code must not create one. */
  private async known(locale: string, otherwise: string): Promise<string> {
    const codes = (await this.index.languages()).map(({ code }) => code);
    return (
      codes.find((code) => code === locale) ?? codes.find((code) => sameLanguage(code, locale)) ?? otherwise
    );
  }
}

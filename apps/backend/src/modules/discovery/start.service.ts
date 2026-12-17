import {
  FEATURE_FLAG_KEYS,
  type CatalogAppConfig,
  type CatalogLanding,
  type HomePage,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { SettingsService } from '../../kernel/settings/settings.service';
import { CatalogIndex } from './catalog-index.service';
import { countLanguages, languageOf } from './languages';
import { Rails } from './rails.service';
import { Viewers } from './viewers.service';

/** What somebody sees first: the configuration of the app, the landing page and the home screen (V01, V03). */
@Injectable()
export class StartService {
  constructor(
    private readonly settings: SettingsService,
    private readonly index: CatalogIndex,
    private readonly viewers: Viewers,
    private readonly rails: Rails,
  ) {}

  async appConfig(): Promise<CatalogAppConfig> {
    const [freeEpisodeCount, languages, flags] = await Promise.all([
      this.settings.get('access.free_episode_count_default'),
      this.index.languages(),
      Promise.all(FEATURE_FLAG_KEYS.map(async (key) => [key, await this.settings.flag(key)] as const)),
    ]);
    return {
      freeEpisodeCount,
      uiLanguages: languages.filter(({ isUiLanguage }) => isUiLanguage).map(languageOf),
      // Both stay empty until the apps are in a store: there is no listing to link to and no old version to refuse.
      storeLinks: { appStore: null, googlePlay: null },
      minimumAppVersions: { ios: null, android: null },
      flags: Object.fromEntries(flags),
    };
  }

  async home(locale?: string): Promise<HomePage> {
    const viewer = await this.viewers.current(locale);
    return this.rails.home(viewer, await this.viewers.visible(viewer));
  }

  async landing(locale?: string): Promise<CatalogLanding> {
    const viewer = await this.viewers.current(locale);
    const visible = await this.viewers.visible(viewer);
    const [{ heroes, rails }, languages, freeEpisodeCount] = await Promise.all([
      this.rails.home(viewer, visible),
      this.index.languages(),
      this.settings.get('access.free_episode_count_default'),
    ]);
    return {
      hero: heroes[0] ?? null,
      rails,
      languages: countLanguages(languages, visible),
      freeEpisodeCount,
    };
  }
}

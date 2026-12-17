import type { EpisodeStatus } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Tx } from '../../prisma/prisma.service';
import type { AccessFieldChange, EpisodeAccessFacts, SeriesCounters } from './catalog.types';

@Injectable()
export class CatalogService {
  async episodeFacts(_episodeIds: readonly string[]): Promise<Map<string, EpisodeAccessFacts>> {
    throw new Error('The body of this method is being written');
  }
  async episodeFactsInTx(_tx: Tx, _episodeId: string): Promise<EpisodeAccessFacts | null> {
    throw new Error('The body of this method is being written');
  }
  async setAccessFields(_tx: Tx, _change: AccessFieldChange): Promise<void> {
    throw new Error('The body of this method is being written');
  }
  async transitionEpisode(
    _tx: Tx,
    _episodeId: string,
    _to: EpisodeStatus,
    _opts: { publishAt?: Date; reason?: string } = {},
  ): Promise<void> {
    throw new Error('The body of this method is being written');
  }
  async setCounters(_tx: Tx, _seriesId: string, _counters: SeriesCounters): Promise<void> {
    throw new Error('The body of this method is being written');
  }
}

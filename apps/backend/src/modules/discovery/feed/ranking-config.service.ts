import { RankingWeightsSchema, SETTINGS, type RankingWeights } from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CacheService } from '../../../kernel/cache/cache.service';

const TTL_SECONDS = 30;

export interface RankingConfigView {
  version: number;
  weights: RankingWeights;
  coldStartWeights: RankingWeights;
  explorationEvery: number;
}

/** The weights of the contract, used while no version is stored. Version 0 marks them in the statistics. */
export const DEFAULT_RANKING: RankingConfigView = {
  version: 0,
  weights: SETTINGS['rec.weights'].default,
  coldStartWeights: SETTINGS['rec.cold_start_weights'].default,
  explorationEvery: SETTINGS['rec.exploration_every_n'].default,
};

/** The active version of the ranking weights (BR-913). */
@Injectable()
export class RankingConfigs {
  private readonly logger = new Logger(RankingConfigs.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  active(): Promise<RankingConfigView> {
    return this.cache.wrap('discovery:ranking-config', TTL_SECONDS, async () => {
      const row = await this.prisma.rankingConfig.findFirst({ where: { isActive: true } });
      if (!row) return DEFAULT_RANKING;
      const weights = RankingWeightsSchema.safeParse(row.weights);
      const coldStartWeights = RankingWeightsSchema.safeParse(row.coldStartWeights);
      if (!weights.success || !coldStartWeights.success) {
        this.logger.error({ version: row.version }, 'The stored ranking weights are not valid');
        return DEFAULT_RANKING;
      }
      return {
        version: row.version,
        weights: weights.data,
        coldStartWeights: coldStartWeights.data,
        explorationEvery: row.explorationEveryN,
      };
    });
  }
}

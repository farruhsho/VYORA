import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Tx } from '../../../prisma/prisma.service';
import {
  PublicationChecks,
  type PublicationBlocker,
  type PublicationCheck,
} from '../../catalog/catalog.types';
import { ProjectsService } from '../../studio-core/projects.service';

/**
 * The gates G1 to G4 of an episode that was made in the studio. An uploaded episode has no project and nothing to check
 * here. While the studio cannot check its own gates, a project blocks its episodes: a gate that nobody looked at is not
 * a passed gate (BR-1001).
 */
@Injectable()
export class ProductionCheck implements OnModuleInit, PublicationCheck {
  constructor(
    private readonly checks: PublicationChecks,
    private readonly projects: ProjectsService,
  ) {}

  onModuleInit(): void {
    this.checks.register('production', this);
  }

  async check(_tx: Tx, episodeId: string): Promise<PublicationBlocker[]> {
    const project = await this.projects.ofEpisode(episodeId);
    if (!project) return [];
    return [
      {
        gate: 'G4_SCENE_OUTPUT',
        code: 'PRODUCTION_NOT_CHECKED',
        message:
          'This episode belongs to a production. Its script, characters and scenes cannot be checked yet.',
        subjectId: project.id,
      },
    ];
  }
}

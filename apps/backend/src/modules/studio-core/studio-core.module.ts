import { Module } from '@nestjs/common';
import { GatesService } from './gates.service';
import { ArtifactDependants, ArtifactSources } from './studio-core.types';

/** Productions, gates and rights checklists: what an approval means (layer 4). */
@Module({
  providers: [ArtifactDependants, ArtifactSources, GatesService],
  exports: [ArtifactDependants, ArtifactSources, GatesService],
})
export class StudioCoreModule {}

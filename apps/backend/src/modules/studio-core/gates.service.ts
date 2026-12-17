import type { ProductionGate } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Tx } from '../../prisma/prisma.service';
import type { ArtifactRef, GateCommand, SystemGateCommand } from './studio-core.types';

@Injectable()
export class GatesService {
  async decide(_tx: Tx, _cmd: GateCommand): Promise<void> {
    throw new Error('The body of this method is being written');
  }
  async recordSystem(_tx: Tx, _cmd: SystemGateCommand): Promise<void> {
    throw new Error('The body of this method is being written');
  }
  async isApproved(_tx: Tx | null, _gate: ProductionGate, _artifact: ArtifactRef): Promise<boolean> {
    throw new Error('The body of this method is being written');
  }
  async require(_tx: Tx | null, _gate: ProductionGate, _artifact: ArtifactRef): Promise<void> {
    throw new Error('The body of this method is being written');
  }
  async artifactChanged(_tx: Tx, _artifact: ArtifactRef): Promise<void> {
    throw new Error('The body of this method is being written');
  }
}

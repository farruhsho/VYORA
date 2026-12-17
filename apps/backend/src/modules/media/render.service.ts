import { Injectable } from '@nestjs/common';
import type { Tx } from '../../prisma/prisma.service';
import type { RenderCommand, RenderJobView } from './media.types';

/* eslint-disable @typescript-eslint/no-unused-vars -- signatures first, the bodies follow in this package */
const open = (): never => {
  throw new Error('Being written');
};

@Injectable()
export class RenderService {
  enqueue(tx: Tx, cmd: RenderCommand): Promise<{ renderJobId: string; duplicate: boolean }> {
    return open();
  }
  cancel(tx: Tx, renderJobId: string): Promise<void> {
    return open();
  }
  find(renderJobId: string): Promise<RenderJobView | null> {
    return open();
  }
}

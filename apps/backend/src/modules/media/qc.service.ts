import { Injectable } from '@nestjs/common';
import type { QcResult } from '@prisma/client';
import type { Tx } from '../../prisma/prisma.service';
import type { PublicationBlocker, QcReportInput, QcReportView } from './media.types';

/* eslint-disable @typescript-eslint/no-unused-vars -- signatures first, the bodies follow in this package */
const open = (): never => {
  throw new Error('Being written');
};

@Injectable()
export class QcService {
  report(tx: Tx, input: QcReportInput): Promise<{ qcReportId: string; result: QcResult }> {
    return open();
  }
  /** The newest report about a cut, for gate G5. Null while the check runs. */
  latestOfVideo(videoAssetId: string, tx?: Tx): Promise<QcReportView | null> {
    return open();
  }
  /** Video READY, captions and sound in the original language, quality check passed, no test material in production. */
  publicationBlockers(tx: Tx, episodeId: string): Promise<PublicationBlocker[]> {
    return open();
  }
}

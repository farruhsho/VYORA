import { Injectable } from '@nestjs/common';
import type { RightsCoverage, RightsSubject, VoiceUse } from './rights.types';

/* eslint-disable @typescript-eslint/no-unused-vars -- signatures first, the bodies follow in this package */
const open = (): never => {
  throw new Error('Being written');
};

@Injectable()
export class RightsService {
  requireVoiceConsent(
    consentId: string,
    scope: { projectId: string; languageCode: string; use: VoiceUse },
  ): Promise<void> {
    return open();
  }
  requireLikenessRelease(releaseId: string, projectId: string): Promise<void> {
    return open();
  }
  coverage(subject: RightsSubject, at: Date): Promise<RightsCoverage> {
    return open();
  }
}

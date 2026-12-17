import type { Me } from '@platform/contracts';
import type { ReactElement } from 'react';
import { SessionProvider } from '@/lib/session/provider';
import { renderApp } from '../../../test/render';

/** Fixtures of the tests in these folders. No page imports this file. */
export const person = (change: Partial<Me> = {}): Me => ({
  id: '0192f0c1-0000-7000-8000-000000000001',
  email: 'aida@example.com',
  emailVerified: true,
  status: 'ACTIVE',
  displayName: 'Aida',
  avatarPresetKey: null,
  countryCode: 'KG',
  ageBand: 'ADULT',
  uiLocale: 'en-US',
  createdAt: '2026-11-02T08:00:00.000Z',
  roles: [],
  permissions: [],
  mfa: { enabled: false, required: false, verifiedThisSession: false },
  staffSession: null,
  premium: { isActive: false, state: null, accessUntil: null },
  flags: {},
  pendingDocuments: [],
  suspension: null,
  deletionScheduledFor: null,
  ...change,
});

export const renderAs = (me: Me | null, ui: ReactElement, segment?: string) =>
  renderApp(
    <SessionProvider hasSession={me !== null} hasGuest allowGuest {...(me ? { initialMe: me } : {})}>
      {ui}
    </SessionProvider>,
    segment,
  );

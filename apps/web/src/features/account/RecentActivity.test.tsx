import type { SecurityEventItem } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, stubApi, type Call } from '../../../test/network';
import { RecentActivity } from './RecentActivity';
import { person, renderAs } from './testing';

const HERE = '0192f0c1-0000-7000-8000-0000000000a1';
const THERE = '0192f0c1-0000-7000-8000-0000000000a2';
const event = (id: string, sessionId: string, deviceName: string): SecurityEventItem => ({
  id,
  type: 'LOGIN_SUCCEEDED',
  occurredAt: '2026-12-17T08:00:00.000Z',
  deviceName,
  countryCode: 'KG',
  sessionId,
});
const EVENTS = [
  event('0192f0c1-0000-7000-8000-0000000000b1', HERE, 'Chrome on Windows'),
  event('0192f0c1-0000-7000-8000-0000000000b2', THERE, 'Pixel 9'),
];
const rows = () => screen.getAllByRole('listitem');
const notMe = (row: HTMLElement) => within(row).queryByRole('button', { name: "That wasn't me" });
const ends = (calls: Call[]) =>
  calls.filter(({ route }) => route.startsWith('DELETE')).map(({ route }) => route);

function start(currentSessionId: string | undefined): Call[] {
  const calls = stubApi(({ route }) =>
    route.includes('/me/security/events') ? json({ items: EVENTS, nextCursor: null }) : json(null, 204),
  );
  renderAs(person(), <RecentActivity currentSessionId={currentSessionId} />);
  return calls;
}

describe('RecentActivity', () => {
  it('offers "That wasn\'t me" for other devices only, never for this one', async () => {
    const calls = start(HERE);
    await screen.findByText('Pixel 9, Kyrgyzstan');
    const [here, there] = rows();
    expect(notMe(here!)).toBeNull();
    fireEvent.click(notMe(there!)!);
    const dialog = await screen.findByRole('dialog', { name: 'Protect your account?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign it out and send the link' }));
    await waitFor(() => expect(ends(calls)).toEqual([`DELETE /api/v1/me/sessions/${THERE}`]));
    expect(calls.find(({ route }) => route.endsWith('/auth/password/forgot'))?.body).toEqual({
      email: 'aida@example.com',
    });
  });
  it('offers it for no event while the session of this device is not known', async () => {
    const calls = start(undefined);
    await screen.findByText('Pixel 9, Kyrgyzstan');
    for (const row of rows()) expect(notMe(row)).toBeNull();
    expect(ends(calls)).toEqual([]);
  });
});

// @vitest-environment node
import { PERMISSIONS } from '@platform/contracts/dist/permissions';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  activeHref,
  ADMIN_MENU,
  ADMIN_NAV,
  ADMIN_SHORTCUTS,
  STUDIO_NAV,
  VIEWER_EXTRA,
  VIEWER_FOOTER,
  VIEWER_TABS,
  visibleGroups,
} from './nav';

const APP = path.resolve(__dirname, '../app');
/** Addresses of all real pages: `app/(staff)/admin/audit/page.tsx` is `/admin/audit`. */
const pages = new Set(
  readdirSync(APP, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('/page.tsx'))
    .map((file) => {
      const parts = file.split('/').slice(0, -1);
      return `/${parts.filter((part) => !part.startsWith('(') && part !== '[locale]' && !part.startsWith('[[...')).join('/')}`;
    }),
);
const viewer = [...VIEWER_TABS, ...VIEWER_EXTRA, ...VIEWER_FOOTER];
const staff = [...STUDIO_NAV, ...ADMIN_NAV].flatMap((group) => group.items);

describe('navigation', () => {
  it.each([...viewer, ...staff].map((item) => [item.href, item] as const))(
    '%s is linked exactly when its page exists',
    (href, item) => {
      expect(item.ready).toBe(pages.has(href));
    },
  );
  it('guards every staff entry with permissions of the catalogue', () => {
    for (const item of staff) {
      expect(item.permission?.length, item.href).toBeGreaterThan(0);
      for (const name of item.permission!) expect(PERMISSIONS, item.href).toHaveProperty([name]);
    }
  });
  it('has no address twice', () => {
    const all = [...viewer, ...staff].map((item) => item.href);
    expect(new Set(all).size).toBe(all.length);
  });
  it('offers the studio in the admin menu under the address and the permission of the studio menu', () => {
    const studio = new Map(
      STUDIO_NAV.flatMap((group) => group.items).map((item) => [item.href, item.permission]),
    );
    expect(ADMIN_SHORTCUTS.map((item) => item.href)).toEqual(['/studio', '/studio/generate']);
    for (const item of ADMIN_SHORTCUTS) {
      expect(item.ready).toBe(pages.has(item.href));
      expect(item.permission).toEqual(studio.get(item.href));
    }
  });
  it('starts the admin menu with four entries without a heading, and every group after them has one', () => {
    const [top, ...groups] = ADMIN_MENU;
    expect(top!.label).toBeUndefined();
    expect(top!.items.map((item) => item.href)).toEqual([
      '/admin',
      '/admin/approvals',
      '/studio',
      '/studio/generate',
    ]);
    expect(groups).toEqual(ADMIN_NAV.slice(1));
    for (const group of groups) expect(group.label).toBeDefined();
  });
  it('shows only what a person may open and drops empty groups', () => {
    expect(visibleGroups(ADMIN_NAV, () => false)).toEqual([]);
    const groups = visibleGroups(ADMIN_NAV, (permission) => permission.includes('audit.read'));
    expect(groups.flatMap((group) => group.items.map((item) => item.href))).toEqual(['/admin/audit']);
  });
  it('marks the closest entry', () => {
    expect(activeHref(staff, '/admin/marketing/calendar/2026')).toBe('/admin/marketing/calendar');
    expect(activeHref(staff, '/admin/marketing')).toBe('/admin/marketing');
    expect(activeHref(viewer, '/discoverx')).toBeUndefined();
  });
});

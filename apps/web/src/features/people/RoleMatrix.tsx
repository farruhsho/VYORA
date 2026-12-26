'use client';

import type { AdminRoleMatrix } from '@platform/contracts';
import { Check, Minus } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { HelpTip } from '@/components/ui/HelpTip';
import { Skeleton } from '@/components/ui/Skeleton';
import { roleLabel } from '@/features/audit/labels';
import { useI18n } from '@/i18n/provider';
import { useRoleMatrix } from './staffApi';

type Role = AdminRoleMatrix['roles'][number];
type Permission = AdminRoleMatrix['permissions'][number];

/** Permissions by area, in the order of the catalogue. */
export function byDomain(permissions: readonly Permission[]): [string, Permission[]][] {
  const groups = new Map<string, Permission[]>();
  for (const permission of permissions) {
    const list = groups.get(permission.domain) ?? [];
    list.push(permission);
    groups.set(permission.domain, list);
  }
  return [...groups.entries()];
}

/**
 * A04, second tab: what each role may do. Read only: editing the permissions of a role (admin.updateRole) waits for a
 * business decision (U-07). A table on a wide screen, one card per role on a phone.
 */
export function RoleMatrix() {
  const { query, dialog } = useRoleMatrix();
  return (
    <>
      {query.isError && !query.data ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <Skeleton className="h-96" />
      ) : (
        <Matrix {...query.data} />
      )}
      {dialog}
    </>
  );
}

function Matrix({ roles, permissions }: AdminRoleMatrix) {
  const { t } = useI18n();
  if (roles.length === 0)
    return <EmptyState title={t('staffRoles.matrixEmptyTitle')} body={t('staffRoles.matrixEmptyBody')} />;
  const name = (role: Role) => {
    const label = roleLabel(t, role.key);
    return label === role.key ? role.name : label;
  };
  const groups = byDomain(permissions);
  const flags = (permission: Permission) => (
    <span className="flex flex-wrap gap-1">
      {permission.ownerOnly && <Badge variant="info" label={t('staffRoles.matrixOwnerOnly')} />}
      {permission.needsSecondApprover && <Badge variant="warning" label={t('staffRoles.matrixFourEyes')} />}
      {permission.isSensitive && <Badge variant="neutral" label={t('staffRoles.matrixSensitive')} />}
    </span>
  );

  return (
    <div className="grid gap-4" data-testid="app-role-matrix">
      <div className="flex flex-wrap items-center gap-x-1">
        <p className="min-w-0 max-w-reading text-body-md text-fg-muted">{t('staffRoles.matrixBody')}</p>
        <HelpTip about={t('staffRoles.tabMatrix')}>{t('staffRoles.matrixDescriptionNote')}</HelpTip>
      </div>

      {/* Phone: one card per role. */}
      <ul className="grid gap-3 md:hidden">
        {roles.map((role) => {
          const held = new Set(role.permissions);
          return (
            <li key={role.id} className="rounded-card border border-line-subtle bg-surface-1 p-4">
              <details>
                <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                  <span className="grid">
                    <span className="text-label-lg">{name(role)}</span>
                    <span className="text-caption text-fg-muted">
                      {t('staffRoles.matrixMembers', { n: role.memberCount })} ·{' '}
                      {t('staffRoles.matrixCount', { n: role.permissions.length })}
                    </span>
                  </span>
                  {role.isSystem && <Badge variant="neutral" label={t('staffRoles.matrixSystem')} />}
                </summary>
                <div className="mt-3 grid gap-3">
                  {groups.map(([domain, list]) => {
                    const mine = list.filter((permission) => held.has(permission.key));
                    if (mine.length === 0) return null;
                    return (
                      <section key={domain} className="grid gap-1">
                        <h3 className="text-label-md text-fg-muted">{domain}</h3>
                        <ul className="grid gap-2">
                          {mine.map((permission) => (
                            <li key={permission.key} className="grid gap-0.5">
                              <span className="type-mono-sm break-all">{permission.key}</span>
                              <span className="text-caption text-fg-muted">{permission.description}</span>
                              {flags(permission)}
                            </li>
                          ))}
                        </ul>
                      </section>
                    );
                  })}
                </div>
              </details>
            </li>
          );
        })}
      </ul>

      {/* Wide screen: permissions down, roles across. */}
      <div className="hidden overflow-x-auto rounded-card border border-line-subtle md:block">
        <table className="w-full border-collapse text-body-sm">
          <caption className="sr-only">{t('staffRoles.tabMatrix')}</caption>
          <thead>
            <tr className="bg-surface-2">
              <th scope="col" className="sticky start-0 z-10 bg-surface-2 p-3 text-start text-label-md">
                {t('staffRoles.matrixPermission')}
              </th>
              {roles.map((role) => (
                <th key={role.id} scope="col" className="min-w-24 p-3 text-center align-bottom text-label-md">
                  <span className="grid gap-0.5">
                    <span>{name(role)}</span>
                    <span className="text-caption font-normal text-fg-muted">
                      {t('staffRoles.matrixMembers', { n: role.memberCount })}
                    </span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          {groups.map(([domain, list]) => (
            <tbody key={domain}>
              <tr>
                <th
                  scope="colgroup"
                  colSpan={roles.length + 1}
                  className="sticky start-0 bg-surface-1 px-3 pt-4 pb-1 text-start text-label-md text-fg-muted"
                >
                  {domain}
                </th>
              </tr>
              {list.map((permission) => (
                <tr key={permission.key} className="border-t border-line-subtle">
                  <th scope="row" className="sticky start-0 z-10 bg-surface-1 p-3 text-start font-normal">
                    <span className="grid max-w-80 gap-1">
                      <span className="type-mono-sm break-all">{permission.key}</span>
                      <span className="text-caption text-fg-muted">{permission.description}</span>
                      {flags(permission)}
                    </span>
                  </th>
                  {roles.map((role) => {
                    const has = role.permissions.includes(permission.key);
                    return (
                      <td key={role.id} className="p-3 text-center">
                        {has ? (
                          <Check
                            aria-label={t('staffRoles.matrixHas')}
                            className="mx-auto size-5 text-success"
                          />
                        ) : (
                          <Minus
                            aria-label={t('staffRoles.matrixHasNot')}
                            className="mx-auto size-4 text-fg-subtle"
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}

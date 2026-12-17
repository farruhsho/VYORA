'use client';

import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useQuery } from '@tanstack/react-query';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { QueryView } from './QueryView';
import { RecentActivity } from './RecentActivity';
import { SECURITY_KEY, SESSIONS_KEY } from './security-keys';
import { SignedInDevices } from './SignedInDevices';
import { SignInMethods } from './SignInMethods';
import { TwoStep } from './TwoStep';

const api = apiFor({ users: usersRoutes });

/** V29. */
export function SecuritySettings() {
  const { t } = useI18n();
  const { me } = useSession();
  const isStaff = me !== null && me.roles.length > 0;
  const security = useQuery({
    queryKey: SECURITY_KEY,
    queryFn: ({ signal }) => api.users.getSecurity(undefined, { signal }),
  });
  const sessions = useQuery({
    queryKey: SESSIONS_KEY,
    queryFn: ({ signal }) => api.users.listSessions(undefined, { signal }),
  });
  return (
    <SettingsPage current="security" title={t('account.securityTitle')}>
      <QueryView
        query={security}
        skeleton={
          <LoadingRegion className="grid gap-4">
            <Skeleton shape="title" />
            <Skeleton />
            <Skeleton shape="row" />
          </LoadingRegion>
        }
      >
        {(data) => (
          <>
            {/* Staff must use it. Viewers are offered it where the platform has opened it for them. */}
            {(data.mfa.enabled || isStaff || me?.flags.viewer_mfa) && <TwoStep mfa={data.mfa} />}
            <SignInMethods security={data} />
          </>
        )}
      </QueryView>
      <SignedInDevices />
      <RecentActivity currentSessionId={sessions.data?.items.find((session) => session.isCurrent)?.id} />
    </SettingsPage>
  );
}

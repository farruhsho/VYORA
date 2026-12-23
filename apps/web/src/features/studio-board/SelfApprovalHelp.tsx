'use client';

import { FixLink } from '@/features/video-studio/FixLink';
import { useSession } from '@/lib/session/provider';
import { useScreensI18n } from './messages';

/** The long list of this tab opens with this one setting found. */
const SETTING = {
  href: '/admin/settings?tab=general&find=studio.allow_self_approval',
  key: 'cloud.fix.settings',
} as const;

/** The way on after SELF_APPROVAL_FORBIDDEN: the setting for a person who may change it, and who can help for the others. */
export function SelfApprovalHelp() {
  const { x } = useScreensI18n();
  const { can } = useSession();
  return can('platform.settings.edit') ? (
    <span className="grid justify-items-start gap-1" data-testid="studio-self-approval">
      {x('script.selfApprovalOwner')}
      <FixLink fix={SETTING} />
    </span>
  ) : (
    <span data-testid="studio-self-approval">{x('script.selfApprovalOther')}</span>
  );
}

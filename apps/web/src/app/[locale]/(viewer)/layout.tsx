import { ViewerFrame } from '@/components/shell/ViewerFrame';
import { UnlockProvider } from '@/features/access/UnlockProvider';

/** Screens of the app: rail on desktop, tabs on a phone. Every locked sheet in them can open its episode. */
export default function ViewerLayout({ children }: { children: React.ReactNode }) {
  return (
    <ViewerFrame offline>
      <UnlockProvider>{children}</UnlockProvider>
    </ViewerFrame>
  );
}

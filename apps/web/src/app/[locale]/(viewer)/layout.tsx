import { ViewerFrame } from '@/components/shell/ViewerFrame';

/** Screens of the app: rail on desktop, tabs on a phone. */
export default function ViewerLayout({ children }: { children: React.ReactNode }) {
  return <ViewerFrame offline>{children}</ViewerFrame>;
}

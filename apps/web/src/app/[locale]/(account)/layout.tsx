import { ViewerFrame } from '@/components/shell/ViewerFrame';

/** The pages about the person: the list, the profile, the settings. Who may open them is decided one level below. */
export default function AccountLayout({ children }: LayoutProps<'/[locale]'>) {
  return (
    <ViewerFrame>
      <div className="mx-auto w-full max-w-300 px-4 py-6 md:px-8 md:py-10">{children}</div>
    </ViewerFrame>
  );
}

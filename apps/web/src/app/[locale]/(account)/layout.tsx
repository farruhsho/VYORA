import { ViewerFrame } from '@/components/shell/ViewerFrame';

/**
 * The pages about the person: the list, the profile, the settings. Who may open them is decided one level below. A word
 * longer than the line breaks instead of widening the page, as with large text.
 */
export default function AccountLayout({ children }: LayoutProps<'/[locale]'>) {
  return (
    <ViewerFrame>
      <div className="mx-auto w-full max-w-300 px-4 py-6 [overflow-wrap:anywhere] md:px-8 md:py-10">
        {children}
      </div>
    </ViewerFrame>
  );
}

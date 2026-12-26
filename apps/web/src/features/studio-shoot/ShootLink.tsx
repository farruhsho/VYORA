'use client';

import { ListVideo } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useShootI18n } from './messages';

/** The way from the board to the page that shoots the whole episode. */
export function ShootLink({ projectId, episodeId }: { projectId: string; episodeId: string }) {
  const { h } = useShootI18n();
  return (
    <div>
      <Button
        iconStart={ListVideo}
        label={h('open')}
        href={`/studio/p/${projectId}/episodes/${episodeId}/shoot`}
        testId="board-shoot-link"
      />
    </div>
  );
}

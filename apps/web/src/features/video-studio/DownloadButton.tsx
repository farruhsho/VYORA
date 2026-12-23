'use client';

import { Download } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { describeError } from '@/lib/api/errors';
import { api } from './api';
import { useStudioI18n } from './messages';

/** Saves the file of a take. Its signed link lives for a short time, so it is asked for on the press. */
export function DownloadButton({ assetId }: { assetId: string }) {
  const { s, t } = useStudioI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const { url } = await api.media.createAssetAccessUrl({
        params: { assetId },
        body: { disposition: 'ATTACHMENT' },
      });
      // The answer of this link is an attachment with a name, so the browser saves it and the page stays.
      const link = document.createElement('a');
      link.href = url;
      link.download = '';
      link.click();
    } catch (error) {
      toast.show({ variant: 'error', message: describeError(t, error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      size="sm"
      iconStart={Download}
      label={s('actions.download')}
      loading={busy}
      onClick={() => void download()}
      testId="studio-download"
    />
  );
}

'use client';

import { Copy, Download } from 'lucide-react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Choice';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { copyText } from '@/lib/clipboard';

/** Shown once (AUTH-010). Each code replaces the app one time. */
export function RecoveryCodes({
  codes,
  saved,
  onSaved,
}: {
  codes: readonly string[];
  saved: boolean;
  onSaved: (saved: boolean) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const download = () => {
    const text = `${t('account.codesFile')}\r\n\r\n${codes.join('\r\n')}\r\n`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'recovery-codes.txt';
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="grid gap-5">
      <Banner variant="warning" body={t('account.codesOnce')} />
      <ol
        className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-card bg-surface-1 p-4 type-mono-md select-all"
        dir="ltr"
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-3">
        <Button
          iconStart={Copy}
          label={t('common.copy')}
          onClick={() => {
            copyText(codes.join('\n')).then(
              () => toast.show({ variant: 'success', message: t('common.copied') }),
              () => toast.show({ variant: 'error', message: t('account.copyFailed') }),
            );
          }}
        />
        <Button iconStart={Download} label={t('account.codesDownload')} onClick={download} />
      </div>
      <Checkbox checked={saved} onChange={onSaved} label={t('account.codesSaved')} />
    </div>
  );
}

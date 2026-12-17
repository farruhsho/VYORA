'use client';

import { useRef, useState } from 'react';
import { LockedEpisodeSheet } from '@/components/media/LockedEpisodeSheet';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Dialog, ReasonDialog } from '@/components/ui/Dialog';
import { LanguagePicker } from '@/components/ui/LanguagePicker';
import { Sheet } from '@/components/ui/Sheet';
import { LOCALES } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';
import { access, poster, type LockedCase } from './fixtures';
import { Row, Section } from './Section';
import type { KitText } from './strings';

type Kind = 'dialog' | 'confirm' | 'reason' | 'sheet' | LockedCase;
const LOCKED: readonly LockedCase[] = ['member', 'guest', 'limit', 'premium'];

export function Overlays({ text }: { text: KitText }) {
  const { t } = useI18n();
  const [language, setLanguage] = useState('ru');
  const [autoUnlock, setAutoUnlock] = useState(false);
  // The kind stays while the window closes, so its text does not change on the way out.
  const [overlay, setOverlay] = useState<{ kind: Kind; open: boolean }>({ kind: 'dialog', open: false });
  const trigger = useRef<HTMLElement>(null);
  const close = () => setOverlay((old) => ({ ...old, open: false }));
  const isOpen = (kind: Kind) => overlay.open && overlay.kind === kind;
  const locked = LOCKED.find((kind) => kind === overlay.kind);
  const buttons: [Kind, string][] = [
    ['dialog', text.openDialog],
    ['confirm', text.openConfirm],
    ['reason', text.openReason],
    ['sheet', text.openSheet],
    ['member', text.openLocked],
    ['guest', text.openLockedGuest],
    ['limit', text.openLockedLimit],
    ['premium', text.openPremium],
  ];
  return (
    <Section id="overlays" title={text.overlays}>
      <Row>
        {buttons.map(([kind, label]) => (
          <Button
            key={kind}
            variant="secondary"
            label={label}
            testId={`open-${kind}`}
            onClick={() => {
              trigger.current = document.activeElement as HTMLElement | null;
              setOverlay({ kind, open: true });
            }}
          />
        ))}
      </Row>
      <Dialog
        open={isOpen('dialog')}
        onClose={close}
        title={text.dialogTitle}
        description={text.dialogBody}
        primaryAction={{ label: t('common.continue'), onClick: close }}
        secondaryAction={{ label: t('common.cancel'), onClick: close }}
      />
      <ConfirmDialog
        open={isOpen('confirm')}
        onClose={close}
        onConfirm={close}
        title={text.confirmTitle}
        body={text.confirmBody}
        confirmLabel={text.delete}
        typeToConfirm={text.series[0]}
        danger
      />
      <ReasonDialog
        open={isOpen('reason')}
        onClose={close}
        onConfirm={close}
        title={text.openReason}
        confirmLabel={t('common.continue')}
        reasons={text.reasons.map((label) => ({ value: label, label }))}
      />
      <Sheet open={isOpen('sheet')} onClose={close} title={t('common.chooseLanguage')}>
        <LanguagePicker
          label={t('common.chooseLanguage')}
          hideLabel
          value={language}
          onChange={setLanguage}
          options={LOCALES.map((locale) => ({
            value: locale.code,
            label: locale.endonym,
            lang: locale.code,
          }))}
        />
      </Sheet>
      {locked && overlay.open && (
        // As in the player: the sheet lives in the frame of the film, here that is the whole window.
        <div className="fixed inset-0 z-50 bg-canvas">
          <div className="relative mx-auto h-full md:aspect-cover">
            <LockedEpisodeSheet
              cover={poster(2)}
              open
              onOpenChange={() => {
                close();
                trigger.current?.focus();
              }}
              episodeNumber={9}
              title={text.episodes[0]!}
              access={access(locked)}
              onUnlockCoins={close}
              onGetCoins={close}
              onWatchAd={close}
              onGetPremium={close}
              onSignUp={close}
              onSignIn={close}
              autoUnlock={{ enabled: autoUnlock, onChange: setAutoUnlock }}
            />
          </div>
        </div>
      )}
    </Section>
  );
}

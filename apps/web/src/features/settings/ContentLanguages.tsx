'use client';

import type { Preferences } from '@platform/contracts';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { useState } from 'react';
import { IconButton } from '@/components/ui/IconButton';
import { Select } from '@/components/ui/Select';
import { LOCALES, localeFromCode } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';

type Languages = Preferences['contentLanguages'];

/**
 * An ordered list that is changed with buttons, so it needs no dragging (WCAG 2.5.7). Each change is said aloud, because
 * a moved row is silent otherwise.
 */
export function ContentLanguages({
  value,
  onChange,
}: {
  value: Languages;
  onChange: (value: Languages) => void;
}) {
  const { t } = useI18n();
  const [said, setSaid] = useState('');
  const nameOf = (code: string) => localeFromCode(code)?.endonym ?? code;

  const move = (index: number, step: 1 | -1) => {
    const next = [...value];
    const [moved] = next.splice(index, 1);
    next.splice(index + step, 0, moved!);
    onChange(next);
    setSaid(t('account.languageMoved', { language: nameOf(moved!), n: index + step + 1 }));
  };
  const free = LOCALES.filter(({ code }) => !value.includes(code));

  return (
    <div className="grid gap-4">
      {value.length > 0 ? (
        <ol className="divide-y divide-line-subtle border-y border-line-subtle">
          {value.map((code, index) => (
            // With large text the three buttons move under the name together instead of widening the page.
            <li key={code} className="flex min-h-14 flex-wrap items-center gap-x-2">
              <span className="w-6 shrink-0 text-body-sm text-fg-subtle tabular-nums" aria-hidden>
                {index + 1}
              </span>
              <span lang={code} className="min-w-0 flex-1 text-body-md">
                {nameOf(code)}
              </span>
              <span className="ms-auto flex gap-2">
                <IconButton
                  icon={ArrowUp}
                  label={t('account.languageUp', { language: nameOf(code) })}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                />
                <IconButton
                  icon={ArrowDown}
                  label={t('account.languageDown', { language: nameOf(code) })}
                  disabled={index === value.length - 1}
                  onClick={() => move(index, 1)}
                />
                <IconButton
                  icon={X}
                  label={t('common.remove', { name: nameOf(code) })}
                  onClick={() => {
                    onChange(value.filter((other) => other !== code));
                    setSaid(t('account.languageRemoved', { language: nameOf(code) }));
                  }}
                />
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-body-md text-fg-muted">{t('account.watchInEmpty')}</p>
      )}
      {free.length > 0 && (
        <div className="w-full md:max-w-80">
          <Select
            ariaLabel={t('account.languageAdd')}
            placeholder={t('account.languageAdd')}
            options={free.map(({ code, endonym }) => ({ value: code, label: endonym, lang: code }))}
            value=""
            onChange={(code) => {
              const added = localeFromCode(code);
              if (added) onChange([...value, added.code]);
            }}
          />
        </div>
      )}
      <p role="status" className="sr-only">
        {said}
      </p>
    </div>
  );
}

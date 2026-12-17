'use client';

import { useCallback, useState } from 'react';
import { usePreferences } from '@/lib/session/preferences';

/** The choice of this visit: it goes along from the feed to a series and back. */
let mutedByPerson = false;

export interface PlayerSettings {
  muted: boolean;
  setMuted: (muted: boolean, by?: 'browser') => void;
  /** Language chosen in this visit. Undefined: the server picks by the saved preferences (LANG-003). */
  audio: string | undefined;
  setAudio: (language: string) => void;
  /** Null: turned off. */
  subtitles: string | null | undefined;
  setSubtitles: (language: string | null) => void;
  autoplay: boolean;
  dataSaver: boolean;
}

const savesData = () =>
  (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

/** Sound, languages and automatic play, shared by every episode of one screen. A language goes into the profile too. */
export function usePlayerSettings(): PlayerSettings {
  const { preferences, update } = usePreferences();
  const [muted, setMutedState] = useState(mutedByPerson);
  const [audio, setAudioState] = useState<string>();
  const [subtitles, setSubtitlesState] = useState<string | null>();

  const languages = preferences?.contentLanguages;
  return {
    muted,
    setMuted: useCallback((next, by) => {
      if (by !== 'browser') mutedByPerson = next;
      setMutedState(next);
    }, []),
    audio,
    setAudio: useCallback(
      (language) => {
        setAudioState(language);
        if (!languages || languages[0] === language) return;
        update({
          contentLanguages: [language, ...languages.filter((other) => other !== language)].slice(0, 16),
        });
      },
      [languages, update],
    ),
    subtitles,
    setSubtitles: useCallback(
      (language) => {
        setSubtitlesState(language);
        update(
          language === null
            ? { subtitlesEnabled: false }
            : { subtitlesEnabled: true, subtitleLanguage: language },
        );
      },
      [update],
    ),
    autoplay: preferences?.autoplayEnabled ?? true,
    dataSaver: preferences?.dataSaverEnabled || (typeof navigator !== 'undefined' && savesData()),
  };
}

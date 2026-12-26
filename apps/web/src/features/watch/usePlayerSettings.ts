'use client';

import { useCallback, useState } from 'react';
import { usePreferences } from '@/lib/session/preferences';

/** The choice of this visit: it goes along from the feed to a series and back. */
let mutedByPerson = false;
/** Quality of this visit: null = automatic. */
let chosenHeight: number | null = null;

/** Speeds of the menu of the player. */
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const RATE_KEY = 'app_player_rate';
const AUTO_KEY = 'app_player_autoplay';

/** "Autoplay" of the menu on this device: null until the person chose, then the profile is not asked. */
function savedAutoplay(): boolean | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(AUTO_KEY);
    return saved === null ? null : saved === '1';
  } catch {
    return null;
  }
}

/** The speed stays on this device between visits. */
function savedRate(): number {
  if (typeof window === 'undefined') return 1;
  try {
    const saved = Number(window.localStorage.getItem(RATE_KEY));
    return SPEEDS.some((speed) => speed === saved) ? saved : 1;
  } catch {
    return 1;
  }
}

export interface PlayerSettings {
  muted: boolean;
  setMuted: (muted: boolean, by?: 'browser') => void;
  /** Language chosen in this visit. Undefined: the server picks by the saved preferences (LANG-003). */
  audio: string | undefined;
  setAudio: (language: string) => void;
  /** Null: turned off. */
  subtitles: string | null | undefined;
  setSubtitles: (language: string | null) => void;
  /** The next episode starts by itself after a short countdown. On by default. */
  autoplay: boolean;
  setAutoplay: (on: boolean) => void;
  dataSaver: boolean;
  /** 1 is normal speed. */
  rate: number;
  /** Also ends a 2x locked by the gesture. */
  setRate: (rate: number) => void;
  /** 2x locked by a finger held at the edge of the picture and dragged up or down. */
  rateLocked: boolean;
  setRateLocked: (locked: boolean) => void;
  /** Highest rendition chosen in this visit; null = automatic. */
  maxHeight: number | null;
  setMaxHeight: (height: number | null) => void;
}

const savesData = () =>
  (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

/** Sound, languages and automatic play, shared by every episode of one screen. A language goes into the profile too. */
export function usePlayerSettings(): PlayerSettings {
  const { preferences, update } = usePreferences();
  const [muted, setMutedState] = useState(mutedByPerson);
  const [audio, setAudioState] = useState<string>();
  const [subtitles, setSubtitlesState] = useState<string | null>();
  const [rate, setRateState] = useState(savedRate);
  const [rateLocked, setRateLocked] = useState(false);
  const [autoplay, setAutoplayState] = useState(savedAutoplay);
  const [maxHeight, setMaxHeightState] = useState(chosenHeight);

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
    rate,
    setRate: useCallback((next) => {
      setRateState(next);
      setRateLocked(false);
      try {
        window.localStorage.setItem(RATE_KEY, String(next));
      } catch {
        // Private mode: the speed lasts for this page.
      }
    }, []),
    rateLocked,
    setRateLocked,
    maxHeight,
    setMaxHeight: useCallback((next) => {
      chosenHeight = next;
      setMaxHeightState(next);
    }, []),
    autoplay: autoplay ?? preferences?.autoplayEnabled ?? true,
    setAutoplay: useCallback((on) => {
      setAutoplayState(on);
      try {
        window.localStorage.setItem(AUTO_KEY, on ? '1' : '0');
      } catch {
        // Private mode: the choice lasts for this page.
      }
    }, []),
    dataSaver: preferences?.dataSaverEnabled || (typeof navigator !== 'undefined' && savesData()),
  };
}

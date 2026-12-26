'use client';

import type { AccessOffer, AccessResult } from '@platform/contracts';
import { createContext } from 'react';

/** What the last attempt of one episode left behind. */
export interface LockedSheetState {
  /** The offer that runs now. */
  pending?: AccessOffer['type'];
  /** The server refused the price on the button: nothing was charged, and `access` holds the new price. */
  priceChanged?: boolean;
  /** Paid: the shackle opens, then the player takes the frame. */
  opened?: boolean;
}

/**
 * The ways in that a locked sheet can offer, for every sheet below the provider. A page that passes its own handlers
 * to the sheet keeps them. `here` is the address of the episode without its query: purchases and sign-ups come back
 * to it.
 */
export interface LockedSheetActions {
  stateOf: (episodeId: string) => LockedSheetState;
  unlockCoins: (access: AccessResult, expectedPrice: number, here: string) => void;
  getCoins: (access: AccessResult, shortfall: number, here: string) => void;
  /** One rewarded ad for this episode: the ad, then the proof of the server, then the episode opens (BR-214). */
  watchAd: (access: AccessResult, here: string) => void;
  getPremium: (access: AccessResult, here: string) => void;
  signUp: (access: AccessResult, here: string) => void;
  signIn: (access: AccessResult, here: string) => void;
}

export const LockedSheetActionsContext = createContext<LockedSheetActions | null>(null);

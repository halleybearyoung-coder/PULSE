import { useEffect, useSyncExternalStore } from 'react';
import type { User } from '../types';

/**
 * Lila Bringhurst: a status the developer hands out with one-time codes. Separate from Surge,
 * with a red checkmark, a red profile and a few small perks. Rename it here.
 */
export const LILA_NAME = 'Lila Bringhurst';
/** Lila Bringhursts can send this many characters (Surge: 4,000, everyone else: 2,000). */
export const LILA_MESSAGE_LENGTH = 3000;
export const LILA_RED = '#e0262f';

export const LILA_PERKS: { perk: string; unique: boolean }[] = [
  { perk: 'Red checkmark next to your name', unique: true },
  { perk: 'Red profile background', unique: true },
  { perk: 'Your name in red in chats', unique: true },
  { perk: 'Red app theme (turn it on below)', unique: true },
  { perk: `${LILA_MESSAGE_LENGTH.toLocaleString()}-character messages`, unique: false },
  { perk: 'Animated (GIF) avatar', unique: false },
];

export function isLila(u: Pick<User, 'lilaSince'> | null | undefined): boolean {
  return !!u?.lilaSince;
}

// ── red app theme (saved on this device) ───────────────

const THEME_KEY = 'pulse.lilaTheme';
const listeners = new Set<() => void>();

export function lilaThemeOn(): boolean {
  try {
    return localStorage.getItem(THEME_KEY) === 'on';
  } catch {
    return false;
  }
}

export function setLilaTheme(on: boolean) {
  try {
    localStorage.setItem(THEME_KEY, on ? 'on' : 'off');
  } catch {
    /* private mode: just this visit */
  }
  listeners.forEach((l) => l());
}

export function useLilaThemePref(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    lilaThemeOn,
  );
}

/** Turns the red theme on for the whole app while you're a Lila Bringhurst and have it switched on. */
export function useLilaTheme(me: Pick<User, 'lilaSince'> | null) {
  const pref = useLilaThemePref();
  const on = pref && isLila(me);
  useEffect(() => {
    const root = document.documentElement;
    if (on) root.dataset.theme = 'lila';
    else if (root.dataset.theme === 'lila') delete root.dataset.theme;
  }, [on]);
}

import type { PremiumPlan, PremiumTier } from '../types';
import { LILA_MESSAGE_LENGTH } from './lila';

/** Rename your premium tier here — it is used everywhere in the UI. */
export const PREMIUM_NAME = 'Surge';

export const PLANS: PremiumPlan[] = [
  {
    tier: 'basic',
    name: `${PREMIUM_NAME} Basic`,
    priceLabel: '$2.99 / month',
    perks: ['4,000-character messages', '50 MB uploads', `${PREMIUM_NAME} profile badge`],
  },
  {
    tier: 'full',
    name: PREMIUM_NAME,
    priceLabel: '$9.99 / month',
    perks: [
      'Everything in Basic',
      'Animated (GIF) avatar',
      'Custom profile banner',
      'Two-colour profile themes',
      '1080p 60fps screen share',
      '500 MB uploads',
    ],
  },
];

export interface Limits {
  maxMessageLength: number;
  maxUploadBytes: number;
  animatedAvatar: boolean;
  banner: boolean;
  profileTheme: boolean;
  hdStream: boolean;
}

/** The server must enforce these too — the client check is only for UX. `lila`: a Lila Bringhurst. */
export function limitsFor(tier: PremiumTier, lila = false): Limits {
  const lim = surgeLimits(tier);
  if (!lila) return lim;
  return { ...lim, maxMessageLength: Math.max(lim.maxMessageLength, LILA_MESSAGE_LENGTH), animatedAvatar: true };
}

function surgeLimits(tier: PremiumTier): Limits {
  switch (tier) {
    case 'full':
      return { maxMessageLength: 4000, maxUploadBytes: 500 << 20, animatedAvatar: true, banner: true, profileTheme: true, hdStream: true };
    case 'basic':
      return { maxMessageLength: 4000, maxUploadBytes: 50 << 20, animatedAvatar: false, banner: false, profileTheme: false, hdStream: false };
    default:
      return { maxMessageLength: 2000, maxUploadBytes: 10 << 20, animatedAvatar: false, banner: false, profileTheme: false, hdStream: false };
  }
}

export const USERNAME_RE = /^[a-z0-9_.]{2,32}$/;

export function validateUsername(name: string): string | null {
  if (name.length < 2) return 'Must be at least 2 characters';
  if (name.length > 32) return 'Must be 32 characters or fewer';
  if (!USERNAME_RE.test(name)) return 'Only lowercase letters, numbers, _ and .';
  if (name.includes('..')) return 'Cannot contain two dots in a row';
  return null;
}

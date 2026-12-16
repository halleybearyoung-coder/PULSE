/**
 * Desktop notifications through the browser's Notification API. They show while Pulse is open
 * in a tab, even a background one. (Alerts with the site fully closed would need a push server.)
 */

export interface NotifyPrefs {
  /** Master switch for desktop notifications on this device. */
  enabled: boolean;
  dms: boolean;
  mentions: boolean;
  /** Every message in servers you're in, not just @mentions. */
  allServer: boolean;
  friendRequests: boolean;
  calls: boolean;
  /** PULSE is waiting for you to approve a step. */
  pulse: boolean;
  /** A short ping, even without desktop notifications. */
  sound: boolean;
}

const KEY = 'pulse.notify';
const PROMPT_KEY = 'pulse.notify.prompt';
const DEFAULTS: NotifyPrefs = { enabled: true, dms: true, mentions: true, allServer: false, friendRequests: true, calls: true, pulse: true, sound: true };

export function getNotifyPrefs(): NotifyPrefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<NotifyPrefs>) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function setNotifyPrefs(patch: Partial<NotifyPrefs>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...getNotifyPrefs(), ...patch }));
  } catch {
    /* private mode */
  }
}

export type NotifyPermission = NotificationPermission | 'unsupported';

export function notifyPermission(): NotifyPermission {
  return typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported';
}

/** Shows the browser's "Allow notifications?" prompt. Must be called from a click. */
export async function askNotifyPermission(): Promise<NotifyPermission> {
  if (notifyPermission() === 'unsupported') return 'unsupported';
  try {
    // Older Safari only supports the callback form.
    return await new Promise<NotificationPermission>((resolve) => {
      const p = Notification.requestPermission(resolve);
      if (p) void p.then(resolve);
    });
  } catch {
    return Notification.permission;
  }
}

/** The "turn on notifications?" banner: hidden once answered or dismissed. */
export function promptDismissed(): boolean {
  try {
    return localStorage.getItem(PROMPT_KEY) === 'dismissed';
  } catch {
    return false;
  }
}
export function dismissPrompt() {
  try {
    localStorage.setItem(PROMPT_KEY, 'dismissed');
  } catch {
    /* private mode */
  }
}

export interface ShowOptions {
  title: string;
  body?: string;
  icon?: string | null;
  /** Same tag replaces the previous notification (e.g. one per chat). */
  tag?: string;
  /** Stays until clicked (calls). */
  sticky?: boolean;
  onClick?: () => void;
}

/** Show a desktop notification if allowed. Returns whether one was shown. */
export function showNotification(o: ShowOptions): boolean {
  if (notifyPermission() !== 'granted') return false;
  try {
    const n = new Notification(o.title, {
      body: o.body?.slice(0, 200),
      icon: o.icon && !o.icon.startsWith('data:image/svg') ? o.icon : `${import.meta.env.BASE_URL}pulse.svg`,
      tag: o.tag,
      requireInteraction: o.sticky,
      silent: true, // Pulse plays its own sound
    });
    n.onclick = () => {
      window.focus();
      o.onClick?.();
      n.close();
    };
    if (!o.sticky) setTimeout(() => n.close(), 8000);
    return true;
  } catch {
    // e.g. Android Chrome only allows notifications from a service worker.
    return false;
  }
}

/** Turn Markdown-ish message text into a short plain preview. */
export function preview(text: string): string {
  return text
    .replace(/\|\|[\s\S]*?\|\|/g, '(spoiler)')
    .replace(/[*_~`>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

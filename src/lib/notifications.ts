/**
 * Desktop notifications through the browser's Notification API. They show while Pulse is open
 * in a tab, even a background one. (Alerts with the site fully closed would need a push server.)
 */
import { isOnlyGif } from './gifs';
import { isStandalone, serviceWorker } from './install';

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
  /** The chat to open when it's clicked, if Pulse had to be reopened. */
  channelId?: string;
}

const clickHandlers = new Map<string, () => void>();
const mobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/.test(navigator.userAgent);

/** Show a desktop notification if allowed. Returns whether one was shown (or handed to the service worker). */
export function showNotification(o: ShowOptions): boolean {
  if (notifyPermission() !== 'granted') return false;
  const icon = o.icon && !o.icon.startsWith('data:image/svg') ? o.icon : `${import.meta.env.BASE_URL}icons/icon-192.png`;
  const body = o.body?.slice(0, 200);
  // Phones (and the installed app on iPhone) only allow notifications from the service worker.
  if (!mobile && !isStandalone()) {
    try {
      const n = new Notification(o.title, { body, icon, tag: o.tag, requireInteraction: o.sticky, silent: true /* Pulse plays its own sound */ });
      n.onclick = () => {
        window.focus();
        o.onClick?.();
        n.close();
      };
      if (!o.sticky) setTimeout(() => n.close(), 8000);
      return true;
    } catch {
      /* fall through to the service worker */
    }
  }
  const tag = o.tag ?? `pulse-${Date.now()}`;
  if (o.onClick) clickHandlers.set(tag, o.onClick);
  void serviceWorker().then((reg) =>
    reg?.showNotification(o.title, { body, icon, tag, requireInteraction: o.sticky, silent: true, data: { channelId: o.channelId ?? null } }).catch(() => {}),
  );
  return true;
}

/** Clicks on notifications the service worker showed come back here. */
export function listenForNotificationClicks(openChannel: (channelId: string) => void) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
    const d = e.data as { type?: string; tag?: string; channelId?: string | null } | null;
    if (d?.type !== 'pulse-notification-click') return;
    const handler = d.tag ? clickHandlers.get(d.tag) : undefined;
    if (handler) {
      clickHandlers.delete(d.tag!);
      handler();
    } else if (d.channelId) openChannel(d.channelId);
  });
}

/** Turn Markdown-ish message text into a short plain preview. */
export function preview(text: string): string {
  if (isOnlyGif(text)) return 'sent a GIF';
  return text
    .replace(/\|\|[\s\S]*?\|\|/g, '(spoiler)')
    .replace(/[*_~`>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

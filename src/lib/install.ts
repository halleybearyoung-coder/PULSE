/**
 * Installing Pulse as an app (a "progressive web app"): its own window and icon on computers,
 * a Home Screen icon on phones. Chrome, Edge and Android hand us an install prompt we can show
 * from a button; Safari has no prompt, so we explain its menu steps instead.
 */
import { useSyncExternalStore } from 'react';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallState =
  /** Running as the installed app right now. */
  | 'app'
  /** Just installed from this tab. */
  | 'installed'
  /** We can show the browser's install prompt (Chrome, Edge, Android, Samsung Internet…). */
  | 'prompt'
  /** iPhone / iPad: Share → Add to Home Screen. */
  | 'ios'
  /** Safari on a Mac: File → Add to Dock. */
  | 'mac-safari'
  /** Firefox on a computer: can't install apps. */
  | 'firefox'
  /** Some other browser: point at its menu. */
  | 'menu';

let deferred: InstallPromptEvent | null = null;
let justInstalled = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(ua);
const isSafari = /Safari\//.test(ua) && !/Chrome\/|Chromium\/|CriOS\/|FxiOS\/|Edg\//.test(ua);
const isFirefox = /Firefox\//.test(ua);

/** Running as the installed app (its own window or from the Home Screen). */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: window-controls-overlay)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function installState(): InstallState {
  if (isStandalone()) return 'app';
  if (justInstalled) return 'installed';
  if (deferred) return 'prompt';
  if (isIOS) return 'ios';
  if (isSafari) return 'mac-safari';
  if (isFirefox && !isAndroid) return 'firefox';
  return 'menu';
}

export const platform = { isIOS, isAndroid, isSafari, isFirefox };

/** Shows the browser's install dialog. Resolves true if the person installed Pulse. */
export async function installApp(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null;
  await e.prompt();
  const { outcome } = await e.userChoice;
  if (outcome === 'accepted') justInstalled = true;
  emit();
  return outcome === 'accepted';
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    installState,
    installState,
  );
}

let started = false;

/** Call once, as early as possible: the install prompt event can fire right after load. */
export function initInstall() {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we show our own "Download" button instead of the browser's banner
    deferred = e as InstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    justInstalled = true;
    emit();
  });
  window.matchMedia?.('(display-mode: standalone)').addEventListener?.('change', emit);
  registerServiceWorker();
}

/** The service worker (public/sw.js). Not in development, where it would cache stale files. */
function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL;
  // The single-file build ("./" base) has no sw.js next to it.
  if (!base.startsWith('/')) return;
  const go = () => navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(() => {});
  if (document.readyState === 'complete') void go();
  else window.addEventListener('load', () => void go(), { once: true });
}

/** The service worker, once it's running (for notifications on phones). */
export async function serviceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
    return reg?.active ? reg : null;
  } catch {
    return null;
  }
}

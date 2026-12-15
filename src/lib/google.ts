import { config } from '../config';

interface GoogleId {
  initialize(opts: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: 'popup' | 'redirect'; auto_select?: boolean }): void;
  renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
  disableAutoSelect(): void;
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

let loader: Promise<void> | null = null;

function loadScript(): Promise<void> {
  loader ??= new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loader = null;
      reject(new Error("Couldn't load Google sign-in. Check your connection or ad blocker."));
    };
    document.head.appendChild(s);
  });
  return loader;
}

export const googleEnabled = () => !!config.googleClientId;

/** Renders Google's official button into `el`; calls back with the ID token (a JWT). */
export async function renderGoogleButton(el: HTMLElement, onCredential: (idToken: string) => void) {
  await loadScript();
  const id = window.google!.accounts.id;
  id.initialize({ client_id: config.googleClientId, callback: (r) => onCredential(r.credential), ux_mode: 'popup', auto_select: false });
  id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', logo_alignment: 'left', width: 300 });
}

export function googleSignOut() {
  window.google?.accounts.id.disableAutoSelect();
}

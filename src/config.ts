const env = import.meta.env;

function parseIce(): RTCIceServer[] {
  const raw = env.VITE_ICE_SERVERS as string | undefined;
  if (raw) {
    try {
      return JSON.parse(raw) as RTCIceServer[];
    } catch {
      console.warn('[pulse] VITE_ICE_SERVERS is not valid JSON, using defaults');
    }
  }
  return [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

const apiUrl = (str(env.VITE_API_URL) || 'http://localhost:8080').replace(/\/$/, '');

const firebase = {
  apiKey: str(env.VITE_FIREBASE_API_KEY),
  authDomain: str(env.VITE_FIREBASE_AUTH_DOMAIN),
  projectId: str(env.VITE_FIREBASE_PROJECT_ID),
  storageBucket: str(env.VITE_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: str(env.VITE_FIREBASE_MESSAGING_SENDER_ID),
  appId: str(env.VITE_FIREBASE_APP_ID),
  databaseURL: str(env.VITE_FIREBASE_DATABASE_URL),
};

const explicit = str(env.VITE_BACKEND) as '' | 'mock' | 'remote' | 'firebase';

export const config = {
  /** mock = in-browser demo, firebase = Firebase (works on GitHub Pages), remote = your own server */
  backend: explicit || (firebase.apiKey || env.PROD ? 'firebase' : 'mock'),
  apiUrl,
  gatewayUrl: str(env.VITE_GATEWAY_URL) || apiUrl.replace(/^http/, 'ws') + '/gateway',
  googleClientId: str(env.VITE_GOOGLE_CLIENT_ID),
  iceServers: parseIce(),
  firebase,
  /** Use Firebase Storage for uploads (needs the Blaze plan). Otherwise images are shrunk and stored inline. */
  firebaseStorage: str(env.VITE_FIREBASE_STORAGE) === 'true',
  /** Point the Firebase SDK at local emulators (firebase emulators:start). */
  firebaseEmulators: str(env.VITE_FIREBASE_EMULATORS) === 'true',
  /** Stripe Payment Links for the premium tiers (optional). */
  stripeLinks: { basic: str(env.VITE_STRIPE_LINK_BASIC), full: str(env.VITE_STRIPE_LINK_FULL) },
  /** Base path the app is served from ("/" locally, "/<repo>/" on GitHub Pages). */
  basePath: env.BASE_URL,
};

/** Absolute URL of the app root, e.g. https://you.github.io/pulse/ */
export function appUrl(): string {
  // new URL() also handles the single-file build's relative base ("./").
  return new URL(config.basePath, location.href).href;
}

export function inviteUrl(code: string): string {
  return `${appUrl()}?invite=${encodeURIComponent(code)}`;
}

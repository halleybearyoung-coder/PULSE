/**
 * Firebase backend: lets the app run from GitHub Pages (or any static host) with no server.
 *
 *   Firebase Auth ............ Google sign-in
 *   Cloud Firestore .......... users, servers, channels, messages, friends, invites
 *   Realtime Database ........ presence, voice states, typing, call signalling
 *   Cloud Storage (optional) . uploads; without it images are shrunk and stored inline
 *
 * Security lives in firebase/firestore.rules and firebase/database.rules.json. Those rules ARE
 * the server: they decide who can read and write what. Publish them before inviting anyone.
 */
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAI, getGenerativeModel, GoogleAIBackend, type Content, type FunctionDeclaration, type GenerativeModel } from 'firebase/ai';
import {
  browserPopupRedirectResolver,
  browserSessionPersistence,
  connectAuthEmulator,
  getAuth,
  initializeAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
  getRedirectResult,
  signOut as fbSignOut,
  type Auth,
  type User as FbUser,
} from 'firebase/auth';
import {
  arrayRemove,
  arrayUnion,
  addDoc,
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type CollectionReference,
  type DocumentData,
  type DocumentReference,
  type Firestore,
  type Query,
  type QuerySnapshot,
  type DocumentSnapshot,
} from 'firebase/firestore';
import {
  connectDatabaseEmulator,
  getDatabase,
  onChildAdded,
  onDisconnect,
  onValue,
  push,
  ref as dbRef,
  remove,
  serverTimestamp,
  set as dbSet,
  type Database,
  type DatabaseReference,
} from 'firebase/database';
import { getDownloadURL, getStorage, ref as storageRef, uploadBytes } from 'firebase/storage';
import { config } from '../../config';
import { accessCode, colorFor, inviteCode, newId } from '../../lib/id';
import { CARL_CHANNEL_ID, CARL_FALLBACK_MODEL, CARL_MODEL, CARL_SYSTEM_PROMPT, CARL_USER_ID, carlUser } from '../../lib/carl';
import { BOT_CHANNELS, isBotChannel, PULSE_USER_ID, pulseUser } from '../../lib/pulseBot';
import { OVERVIEW_USER_ID, overviewUser } from '../../lib/overviewBot';
import { botText } from '../../lib/botStyle';
import { compressImage, imageSize } from '../../lib/image';
import { parseInviteCode } from '../../lib/invite';
import { limitsFor, PLANS, PREMIUM_NAME, validateUsername } from '../../lib/premium';
import { isLila, LILA_NAME } from '../../lib/lila';
import { makePasskey, normalizePasskey, openPassword, PASSKEY_LENGTH, passkeyLoginId, sealPassword, type SealedPassword } from '../../lib/passkey';
import { inlineUpload } from '../../lib/uploads';
import type {
  AccessCode,
  ChatInvite,
  Attachment,
  CallSignal,
  Channel,
  GatewayEvent,
  ID,
  Me,
  Message,
  MessageKind,
  PremiumPlan,
  PremiumTier,
  CodeTier,
  Presence,
  ProfilePatch,
  Relationship,
  SearchInfo,
  Server,
  StatusSetting,
  User,
  VoiceState,
  VoiceStateInput,
} from '../../types';
import type { AiContent, AiTools, Backend, DevTools, GatewayStatus, ReadState, UploadPurpose } from '../backend';
import { ApiError, AuthError } from '../errors';

type UserDoc = Omit<User, 'presence'> & { onboarded: boolean };
interface PrivateDoc {
  email: string;
  status: StatusSetting;
}
type PublicStatus = 'online' | 'idle' | 'dnd' | 'offline';

const PAGE = 50;
const NOT_FOUND = "Hm, that didn't work. Double check the username is correct.";

// ── normalising documents ─────────────────────────────

const num = (v: unknown): number => (typeof v === 'number' ? v : ((v as { toMillis?: () => number } | null)?.toMillis?.() ?? 0));
const text = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);

function normUser(id: ID, d: DocumentData): UserDoc {
  const premium: PremiumTier = d.premium === 'basic' || d.premium === 'full' ? d.premium : 'none';
  const badges = Array.isArray(d.badges) ? [...d.badges] : [];
  if (premium !== 'none' && !badges.includes('premium')) badges.push('premium');
  return {
    id,
    username: text(d.username),
    displayName: text(d.displayName) || text(d.username) || 'Unknown',
    avatarUrl: d.avatarUrl ?? null,
    bannerUrl: d.bannerUrl ?? null,
    accentColor: text(d.accentColor, '#3a3d47'),
    themeColors: Array.isArray(d.themeColors) && d.themeColors.length === 2 ? [d.themeColors[0], d.themeColors[1]] : null,
    bio: text(d.bio),
    pronouns: text(d.pronouns),
    customStatus: text(d.customStatus),
    premium,
    premiumSince: d.premiumSince == null ? null : num(d.premiumSince) || null,
    lilaSince: d.lilaSince == null ? null : num(d.lilaSince) || null,
    badges,
    bot: false,
    createdAt: num(d.createdAt),
    onboarded: d.onboarded === true,
  };
}

function normServer(id: ID, d: DocumentData): Server {
  return {
    id,
    name: text(d.name, 'Server'),
    iconUrl: d.iconUrl ?? null,
    ownerId: text(d.ownerId),
    memberIds: Array.isArray(d.memberIds) ? d.memberIds : [],
    createdAt: num(d.createdAt),
    private: d.private === true,
    bannedIds: Array.isArray(d.bannedIds) ? d.bannedIds : [],
  };
}

function normChannel(id: ID, d: DocumentData, serverId: ID | null): Channel {
  return {
    id,
    type: d.type === 'voice' || d.type === 'dm' || d.type === 'group' ? d.type : 'text',
    serverId,
    name: text(d.name),
    topic: text(d.topic),
    position: num(d.position),
    recipientIds: Array.isArray(d.recipientIds) ? d.recipientIds : [],
    lastMessageAt: num(d.lastMessageAt),
  };
}

function normMessage(id: ID, d: DocumentData, channelId: ID): Message {
  return {
    id,
    channelId,
    authorId: text(d.authorId),
    content: text(d.content),
    kind: d.kind === 'system' || d.kind === 'call' ? d.kind : 'default',
    createdAt: num(d.createdAt),
    editedAt: d.editedAt == null ? null : num(d.editedAt),
    replyToId: d.replyToId ?? null,
    attachments: Array.isArray(d.attachments) ? d.attachments : [],
    reactions: Array.isArray(d.reactions) ? d.reactions : [],
    nonce: typeof d.nonce === 'string' ? d.nonce : undefined,
    ...(d.search && Array.isArray(d.search.sources) && {
      search: {
        sources: (d.search.sources as { title?: unknown; uri?: unknown }[])
          .filter((x) => typeof x?.uri === 'string' && /^https:\/\//.test(x.uri))
          .slice(0, 8)
          .map((x) => ({ title: text(x.title) || 'Source', uri: x.uri as string })),
        html: typeof d.search.html === 'string' ? d.search.html : undefined,
      },
    }),
  };
}

function normVoice(userId: ID, d: Record<string, unknown> | null): VoiceState | null {
  if (!d || typeof d.channelId !== 'string') return null;
  return {
    userId,
    channelId: d.channelId,
    serverId: typeof d.serverId === 'string' ? d.serverId : null,
    muted: d.muted === true,
    deafened: d.deafened === true,
    video: d.video === true,
    screen: d.screen === true,
    joinedAt: num(d.joinedAt),
  };
}

function slugChannelName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9\-_]/g, '')
    .replace(/-+/g, '-')
    .slice(0, 100);
}

/** Turn Firebase errors into something a person can act on. */
export function friendlyFirebaseError(err: unknown, denied?: string): ApiError {
  if (err instanceof ApiError) return err;
  const code = String((err as { code?: string })?.code ?? '');
  const message = String((err as { message?: string })?.message ?? err);
  if (code === 'permission-denied' || /permission[_ ]denied/i.test(message)) {
    return new ApiError(denied ?? "Firebase said no (permission denied). If you're the owner, make sure you published the rules in the firebase/ folder.", 403);
  }
  if (code === 'unavailable') return new ApiError("Can't reach Firebase right now. Check your internet connection.", 0);
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return new ApiError('Sign-in was cancelled.');
  if (code === 'auth/popup-blocked') return new ApiError('Your browser blocked the sign-in popup. Allow popups for this site and try again.');
  if (code === 'auth/unauthorized-domain')
    return new ApiError(`This site (${location.hostname}) isn't allowed to sign in yet. Add it in Firebase console → Authentication → Settings → Authorized domains.`);
  if (code === 'auth/operation-not-allowed') return new ApiError('That sign-in method is turned off. Enable it in Firebase console → Authentication → Sign-in method.');
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found' || code === 'auth/invalid-login-credentials')
    return new ApiError("That email and password don't match.");
  if (code === 'auth/email-already-in-use') return new ApiError("There's already an account with that email. Sign in instead.");
  if (code === 'auth/invalid-email') return new ApiError("That doesn't look like an email address.");
  if (code === 'auth/weak-password') return new ApiError('Pick a stronger password (at least 8 characters).');
  if (code === 'auth/too-many-requests') return new ApiError('Too many tries. Wait a few minutes and try again.');
  if (code === 'auth/missing-password') return new ApiError('Enter your password.');
  if (code === 'auth/requires-recent-login') return new ApiError('For safety, sign out and sign in again, then choose your password.');
  if (code === 'auth/credential-already-in-use') return new ApiError('Another account already uses this email with a password. Sign in with that password instead.');
  if (code === 'auth/network-request-failed') return new ApiError("Couldn't reach Google. Check your internet connection.");
  return new ApiError(message.replace(/^Firebase: /, ''));
}

/** What Carl says when Gemini can't answer. */
/** Gemini's HTTP status for an error (0 if it never answered). */
function aiStatus(err: unknown): number {
  return (err as { customErrorData?: { status?: number } })?.customErrorData?.status ?? 0;
}
/** The error's own words, without the request URL (which mentions "models/…:generateContent"). */
function aiMessage(err: unknown): string {
  return String((err as { message?: string })?.message ?? err).replace(/https?:\/\/\S+/g, '');
}

function carlTrouble(err: unknown): string {
  const status = aiStatus(err);
  const text = aiMessage(err);
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(text)) return "I'm getting a lot of questions right now. Try me again in a minute.";
  if (status === 401 && /App Check/i.test(text))
    return "Firebase App Check is blocking me. The app's developer needs to set up App Check (or switch its enforcement off for AI Logic).";
  if (status === 403 || /SERVICE_DISABLED|has not been used|api-not-enabled/i.test(text))
    return "My brain isn't switched on yet. The app's developer needs to enable Firebase AI Logic (Gemini) for this project.";
  if (status === 404) return "I can't reach my brain (that Gemini model isn't available). The app's developer can change it with VITE_CARL_MODEL.";
  if (/took too long/i.test(text)) return 'Sorry, I took too long thinking about that. Try asking again?';
  if (/SAFETY|blocked/i.test(text)) return "I'd rather not answer that one. Ask me something else?";
  if (status >= 500) return 'Gemini is having a hiccup. Try again in a moment?';
  return "Something went wrong on my end. Try again in a moment?";
}

function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new ApiError(message, 0)), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

export class FirebaseBackend implements Backend {
  readonly kind = 'firebase' as const;
  readonly setupProblem: string | null;

  private app!: FirebaseApp;
  private auth!: Auth;
  private fs!: Firestore;
  private db!: Database;
  private authReady: Promise<FbUser | null> = Promise.resolve(null);

  private uid: ID | null = null;
  private gen = 0;
  private ready = false;
  private emitFn: ((e: GatewayEvent) => void) | null = null;
  private statusFn: ((s: GatewayStatus) => void) | undefined;
  private unsubs: (() => void)[] = [];
  private serverChannelUnsubs = new Map<ID, () => void>();
  private channelUnsubs = new Map<ID, () => void>();
  private focusUnsubs = new Map<ID, () => void>();

  // caches mirrored from the listeners
  private userDocs = new Map<ID, UserDoc>();
  private priv: PrivateDoc | null = null;
  /** admins/{uid}: exists only for the app's developer accounts (made in the Firebase console). */
  /** This account's /admins doc: present only for the app's developer (set in Firebase, never by the app). */
  private adminDoc: { role?: string } | null = null;
  private connected = new Set<ID>();
  private statusOf = new Map<ID, PublicStatus>();
  private servers = new Map<ID, Server>();
  private channels = new Map<ID, Channel>();
  private rels = new Map<ID, Relationship>();
  private voiceRaw: Record<ID, VoiceState> = {};
  private voice = new Map<ID, VoiceState>();
  private myVoice: VoiceState | null = null;
  private typingSeen = new Map<string, number>();
  private readyAt = 0;
  private serverOffset = 0;
  /** DM id → how far you've read it (userPrivate/{uid}/reads). */
  private reads = new Map<ID, number>();
  /** When read tracking started for you; DMs with nothing saved count from here. */
  private readBase = 0;
  /** The password you just typed (never saved as is): it gets locked with your passkey once you're in. */
  private pendingPassword: string | null = null;
  private connRef: DatabaseReference | null = null;
  private wasConnected = false;

  constructor() {
    const fb = config.firebase;
    const emu = config.firebaseEmulators;
    if (!emu && (!fb.apiKey || !fb.projectId)) {
      this.setupProblem = 'Firebase isn\'t configured yet. Add your Firebase web config to ".env.production" (see SETUP.md) and rebuild.';
      return;
    }
    this.setupProblem = null;
    const projectId = fb.projectId || 'demo-pulse';
    // getApps() guard: hot reload in dev re-runs this module.
    const reused = getApps().length > 0;
    this.app = reused
      ? getApp()
      : initializeApp({
          ...fb,
          apiKey: fb.apiKey || 'demo-api-key',
          projectId,
          authDomain: fb.authDomain || `${projectId}.firebaseapp.com`,
          databaseURL: fb.databaseURL || (emu ? `http://127.0.0.1:9000?ns=${projectId}-default-rtdb` : `https://${projectId}-default-rtdb.firebaseio.com`),
        });
    // With the emulators, each tab keeps its own sign-in so you can test two people side by side.
    this.auth =
      emu && !reused
        ? initializeAuth(this.app, { persistence: browserSessionPersistence, popupRedirectResolver: browserPopupRedirectResolver })
        : getAuth(this.app);
    this.fs = reused ? getFirestore(this.app) : initializeFirestore(this.app, { ignoreUndefinedProperties: true });
    this.db = getDatabase(this.app);
    if (emu && !reused) {
      // Use the same host name as the page (localhost vs 127.0.0.1): browsers wall off storage
      // between different sites, and the emulator's sign-in hand-off relies on that storage.
      const host = location.hostname === 'localhost' ? 'localhost' : '127.0.0.1';
      connectAuthEmulator(this.auth, `http://${host}:9099`, { disableWarnings: true });
      connectFirestoreEmulator(this.fs, '127.0.0.1', 8080);
      connectDatabaseEmulator(this.db, '127.0.0.1', 9000);
    }
    // Test mode signs in by redirect (see signInWithGooglePopup): pick up the result on return.
    const redirect = emu
      ? getRedirectResult(this.auth).catch((err) => console.warn('[firebase] redirect sign-in failed', friendlyFirebaseError(err).message))
      : Promise.resolve();
    this.authReady = redirect.then(() => this.auth.authStateReady()).then(() => this.auth.currentUser);
    onAuthStateChanged(this.auth, (u) => {
      if (!u && this.ready) window.dispatchEvent(new CustomEvent('pulse:auth-expired'));
    });
  }

  // ── small helpers ─────────────────────────────────────

  private requireUid(): ID {
    this.uid ??= this.auth?.currentUser?.uid ?? null;
    if (!this.uid) throw new AuthError();
    return this.uid;
  }

  private out(e: GatewayEvent) {
    if (this.ready) this.emitFn?.(e);
  }

  private async guard<T>(fn: () => Promise<T>, denied?: string): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      throw friendlyFirebaseError(err, denied);
    }
  }

  private presenceOf(id: ID): Presence {
    if (!this.connected.has(id)) return 'offline';
    return this.statusOf.get(id) ?? 'online';
  }

  private pub(d: UserDoc): User {
    return {
      id: d.id,
      username: d.username,
      displayName: d.displayName,
      avatarUrl: d.avatarUrl,
      bannerUrl: d.bannerUrl,
      accentColor: d.accentColor,
      themeColors: d.themeColors,
      bio: d.bio,
      pronouns: d.pronouns,
      presence: this.presenceOf(d.id),
      customStatus: d.customStatus,
      premium: d.premium,
      premiumSince: d.premiumSince,
      lilaSince: d.lilaSince ?? null,
      badges: d.badges,
      bot: false,
      createdAt: d.createdAt,
    };
  }

  private async userById(id: ID): Promise<User | null> {
    if (id === CARL_USER_ID) return carlUser;
    if (id === PULSE_USER_ID) return pulseUser;
    if (id === OVERVIEW_USER_ID) return overviewUser;
    let d = this.userDocs.get(id);
    if (!d) {
      const snap = await getDoc(doc(this.fs, 'users', id)).catch(() => null);
      if (!snap?.exists()) return null;
      d = normUser(id, snap.data());
      this.userDocs.set(id, d);
    }
    return this.pub(d);
  }

  private myDoc(): UserDoc {
    const d = this.userDocs.get(this.requireUid());
    if (!d) throw new ApiError('Still loading your profile — try again in a second.');
    return d;
  }

  private me(): Me {
    const d = this.myDoc();
    const status = this.priv?.status ?? 'online';
    return {
      ...this.pub(d),
      presence: status === 'invisible' ? 'offline' : status,
      email: this.priv?.email ?? '',
      status,
      onboarded: d.onboarded,
      admin: !!this.adminDoc,
      needsPassword: !(this.auth?.currentUser?.providerData ?? []).some((p) => p.providerId === 'password'),
    };
  }

  private publicStatus(): PublicStatus {
    const s = this.priv?.status ?? 'online';
    return s === 'invisible' ? 'offline' : s;
  }

  private ch(id: ID): Channel {
    const c = this.channels.get(id);
    if (!c) throw new ApiError('Unknown channel', 404);
    return c;
  }

  private chRef(ch: Channel): DocumentReference {
    return ch.serverId ? doc(this.fs, 'servers', ch.serverId, 'channels', ch.id) : doc(this.fs, 'dms', ch.id);
  }

  private msgs(ch: Channel): CollectionReference {
    // CARL BOT's chat is private to each person: users/{uid}/carl
    if (isBotChannel(ch.id)) return collection(this.fs, 'users', this.requireUid(), ch.id);
    return collection(this.chRef(ch), 'messages');
  }

  private ownedServer(id: ID): Server {
    const s = this.servers.get(id);
    if (!s) throw new ApiError('Unknown server', 404);
    if (s.ownerId !== this.uid) throw new ApiError('Only the server owner can do that', 403);
    return s;
  }

  private canBeIn(userId: ID, channelId: ID): boolean {
    const ch = this.channels.get(channelId);
    if (!ch) return false;
    if (ch.serverId) return !!this.servers.get(ch.serverId)?.memberIds.includes(userId);
    return ch.recipientIds.includes(userId);
  }

  private now(): number {
    return Date.now() + this.serverOffset;
  }

  // ── auth ──────────────────────────────────────────────

  async restoreSession() {
    if (this.setupProblem) return false;
    const u = await this.authReady;
    this.uid = u?.uid ?? null;
    return !!u;
  }

  async signInWithGooglePopup() {
    if (this.setupProblem) throw new ApiError(this.setupProblem);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    if (config.firebaseEmulators) {
      // Test mode: go to the emulator's fake Google page in this same tab and come back.
      // Its pop-up version only works if the pop-up can reach back into this tab, which
      // fails in embedded browsers (like an app's preview pane) that open pop-ups separately.
      await this.guard(() => signInWithRedirect(this.auth, provider));
      return new Promise<void>(() => {}); // the page is navigating away
    }
    const cred = await this.guard(() => signInWithPopup(this.auth, provider));
    this.uid = cred.user.uid;
  }

  async signInWithGoogle(idToken: string) {
    if (this.setupProblem) throw new ApiError(this.setupProblem);
    const cred = await this.guard(() => signInWithCredential(this.auth, GoogleAuthProvider.credential(idToken)));
    this.uid = cred.user.uid;
  }

  /** Local emulator only: the Auth emulator accepts unsigned fake Google tokens. */
  async signInWithEmulator(name: string) {
    if (!config.firebaseEmulators) throw new ApiError('Only available with the local emulators');
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'tester';
    const fakeToken = JSON.stringify({ sub: `emu-${slug}`, email: `${slug}@example.com`, email_verified: true, name });
    const cred = await this.guard(() => signInWithCredential(this.auth, GoogleAuthProvider.credential(fakeToken)));
    this.uid = cred.user.uid;
  }

  async signOut() {
    const uid = this.uid;
    if (uid && this.ready) {
      await Promise.allSettled([remove(dbRef(this.db, `voice/${uid}`)), this.connRef ? remove(this.connRef) : Promise.resolve()]);
    }
    this.stop();
    this.uid = null;
    this.pendingPassword = null;
    if (!this.setupProblem) await fbSignOut(this.auth);
  }

  /** First sign-in: create the profile, a private doc and claim a free username. */
  private async ensureUser(u: FbUser) {
    const uref = doc(this.fs, 'users', u.uid);
    const pref = doc(this.fs, 'userPrivate', u.uid);
    const [snap, psnap] = await Promise.all([getDoc(uref), getDoc(pref)]);
    if (snap.exists()) {
      if (!psnap.exists()) await setDoc(pref, { email: u.email ?? '', status: 'online' });
      return;
    }
    const email = u.email ?? '';
    let base = (email.split('@')[0] || u.displayName || 'user').toLowerCase().replace(/[^a-z0-9_.]/g, '').replace(/\.{2,}/g, '.').slice(0, 24);
    if (base.length < 2) base = 'user';
    await runTransaction(this.fs, async (tx) => {
      let name = base;
      for (let i = 0; i < 8; i++) {
        const taken = await tx.get(doc(this.fs, 'usernames', name));
        if (!taken.exists()) break;
        name = `${base}${Math.floor(1000 + Math.random() * 9000)}`;
      }
      tx.set(doc(this.fs, 'usernames', name), { uid: u.uid });
      tx.set(uref, {
        id: u.uid,
        username: name,
        displayName: (u.displayName || base).slice(0, 32),
        avatarUrl: u.photoURL ?? null,
        bannerUrl: null,
        accentColor: colorFor(u.uid),
        themeColors: null,
        bio: '',
        pronouns: '',
        customStatus: '',
        premium: 'none',
        premiumSince: null,
        badges: [],
        bot: false,
        createdAt: Date.now(),
        onboarded: false,
      });
      tx.set(pref, { email, status: 'online' });
    });
  }

  // ── connecting ────────────────────────────────────────

  connect(onEvent: (e: GatewayEvent) => void, onStatus?: (s: GatewayStatus) => void) {
    this.emitFn = onEvent;
    this.statusFn = onStatus;
    onStatus?.('connecting');
    const gen = ++this.gen;
    withTimeout(
      this.start(gen),
      20_000,
      "Couldn't finish connecting to Firebase. Check that Firestore and the Realtime Database are both created, and that VITE_FIREBASE_DATABASE_URL is right.",
    ).catch((err) => {
      if (gen !== this.gen) return;
      if (err instanceof AuthError) {
        window.dispatchEvent(new CustomEvent('pulse:auth-expired'));
        return;
      }
      console.error('[firebase] connect failed', err);
      onStatus?.('closed');
      window.dispatchEvent(new CustomEvent('pulse:connect-error', { detail: friendlyFirebaseError(err).message }));
    });
    return () => {
      if (gen === this.gen) this.stop();
    };
  }

  private stop() {
    this.gen++;
    this.ready = false;
    this.unsubs.splice(0).forEach((u) => u());
    for (const m of [this.serverChannelUnsubs, this.channelUnsubs, this.focusUnsubs]) {
      m.forEach((u) => u());
      m.clear();
    }
    this.userDocs.clear();
    this.servers.clear();
    this.channels.clear();
    this.rels.clear();
    this.reads.clear();
    this.readBase = 0;
    this.voice.clear();
    this.voiceRaw = {};
    this.connected.clear();
    this.statusOf.clear();
    this.wasConnected = false;
  }

  /**
   * onSnapshot that re-subscribes after an error. Needed because a listener opened a moment
   * before the document it depends on is saved (e.g. right after creating a server) gets
   * rejected by the rules once and is then dead.
   */
  private resilient(q: Query, onNext: (snap: QuerySnapshot) => void, label: string, onError?: () => void, includeMetadataChanges = false): () => void {
    let un: (() => void) | null = null;
    let stopped = false;
    let delay = 600;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sub = () => {
      un = onSnapshot(
        q,
        { includeMetadataChanges },
        (snap) => {
          delay = 600;
          onNext(snap);
        },
        (err) => {
          console.warn(`[firebase] ${label} listener error, retrying`, err.code);
          un = null;
          onError?.();
          if (stopped) return;
          timer = setTimeout(sub, delay);
          delay = Math.min(delay * 2, 30_000);
        },
      );
    };
    sub();
    return () => {
      stopped = true;
      clearTimeout(timer);
      un?.();
    };
  }

  private listenQuery(q: Query, handler: (snap: QuerySnapshot, first: boolean) => void | Promise<void>): Promise<void> {
    return new Promise((resolve, reject) => {
      let first = true;
      const un = onSnapshot(
        q,
        (snap) => {
          const r = handler(snap, first);
          if (first) {
            first = false;
            Promise.resolve(r).then(resolve, reject);
          }
        },
        (err) => {
          if (first) {
            first = false;
            reject(err);
          } else console.warn('[firebase] listener error', err);
        },
      );
      this.unsubs.push(un);
    });
  }

  private listenDoc(r: DocumentReference, handler: (snap: DocumentSnapshot, first: boolean) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      let first = true;
      const un = onSnapshot(
        r,
        (snap) => {
          handler(snap, first);
          if (first) {
            first = false;
            resolve();
          }
        },
        (err) => {
          if (first) {
            first = false;
            reject(err);
          } else console.warn('[firebase] listener error', err);
        },
      );
      this.unsubs.push(un);
    });
  }

  private listenRtdb(path: string, handler: (v: Record<string, unknown>) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      let first = true;
      const un = onValue(
        dbRef(this.db, path),
        (snap) => {
          handler((snap.val() ?? {}) as Record<string, unknown>);
          if (first) {
            first = false;
            resolve();
          }
        },
        (err) => {
          if (first) {
            first = false;
            reject(err);
          } else console.warn('[firebase] realtime listener error', err);
        },
      );
      this.unsubs.push(un);
    });
  }

  private async start(gen: number) {
    const u = this.auth.currentUser ?? (await this.authReady);
    if (!u) throw new AuthError();
    const uid = u.uid;
    this.uid = uid;
    this.ready = false;
    await this.ensureUser(u);
    if (gen !== this.gen) return;
    this.readyAt = Date.now();
    this.connected.add(uid);

    this.unsubs.push(onValue(dbRef(this.db, '.info/serverTimeOffset'), (s) => void (this.serverOffset = Number(s.val()) || 0)));

    await Promise.all([
      this.listenQuery(collection(this.fs, 'users'), (snap, first) => this.onUsers(snap, first)),
      this.listenDoc(doc(this.fs, 'userPrivate', uid), (snap, first) => {
        const d = snap.data() ?? {};
        this.priv = { email: text(d.email), status: (['online', 'idle', 'dnd', 'invisible'] as const).includes(d.status) ? d.status : 'online' };
        if (!first) this.out({ t: 'ME_UPDATE', d: this.me() });
      }),
      this.listenQuery(collection(this.fs, 'users', uid, 'relationships'), (snap, first) => this.onRelationships(snap, first)),
      this.listenDoc(doc(this.fs, 'admins', uid), (snap, first) => {
        this.adminDoc = snap.exists() ? (snap.data() as FirebaseBackend['adminDoc']) : null;
        if (!first) this.out({ t: 'ME_UPDATE', d: this.me() });
      }),
      this.listenQuery(query(collection(this.fs, 'servers'), where('memberIds', 'array-contains', uid)), (snap, first) => this.onServers(snap, first)),
      this.listenQuery(query(collection(this.fs, 'dms'), where('recipientIds', 'array-contains', uid)), (snap, first) => this.onDMs(snap, first)),
      // Not needed to start: without it the app just can't count what came in while you were away.
      this.listenQuery(collection(this.fs, 'userPrivate', uid, 'reads'), (snap, first) => this.onReads(uid, snap, first)).catch((err) => console.warn('[firebase] read state', err)),
      this.listenRtdb('presence', (v) => this.onPresence(v)),
      this.listenRtdb('status', (v) => this.onStatusSettings(v)),
      this.listenRtdb('voice', (v) => this.onVoice(v)),
    ]);
    if (gen !== this.gen) return;

    await this.addBotChats(uid);
    if (gen !== this.gen) return;
    void this.ensurePasskey(uid).catch((err) => console.warn('[firebase] passkey', err));
    this.trackConnection(uid);
    for (const c of this.channels.values()) this.watchChannel(c);
    this.listenInbox(uid);
    this.recomputeVoice(true);

    this.ready = true;
    this.emitFn?.({
      t: 'READY',
      d: {
        me: this.me(),
        users: [...[...this.userDocs.values()].map((d) => this.pub(d)), carlUser, pulseUser, overviewUser],
        servers: [...this.servers.values()],
        channels: [...this.channels.values()],
        relationships: [...this.rels.values()],
        voiceStates: [...this.voice.values()],
      },
    });
    this.statusFn?.('connected');
  }

  /** Presence: one RTDB entry per open tab, removed automatically when it disconnects. */
  private trackConnection(uid: ID) {
    const un = onValue(dbRef(this.db, '.info/connected'), async (snap) => {
      if (snap.val() !== true) {
        if (this.wasConnected) this.statusFn?.('reconnecting');
        return;
      }
      if (this.wasConnected) this.statusFn?.('connected');
      this.wasConnected = true;
      try {
        const conn = push(dbRef(this.db, `presence/${uid}`));
        this.connRef = conn;
        await onDisconnect(conn).remove();
        await dbSet(conn, true);
        await dbSet(dbRef(this.db, `status/${uid}`), this.publicStatus());
        if (this.myVoice) {
          const vr = dbRef(this.db, `voice/${uid}`);
          await onDisconnect(vr).remove();
          await dbSet(vr, this.myVoice);
        }
      } catch (err) {
        console.warn('[firebase] presence', err);
      }
    });
    this.unsubs.push(un);
  }

  // ── listener handlers ─────────────────────────────────

  private onUsers(snap: QuerySnapshot, first: boolean) {
    for (const c of snap.docChanges()) {
      if (c.type === 'removed') {
        this.userDocs.delete(c.doc.id);
        continue;
      }
      const d = normUser(c.doc.id, c.doc.data());
      this.userDocs.set(d.id, d);
      if (first) continue;
      if (d.id === this.uid) this.out({ t: 'ME_UPDATE', d: this.me() });
      this.out({ t: 'USER_UPDATE', d: this.pub(d) });
    }
  }

  private onRelationships(snap: QuerySnapshot, first: boolean) {
    for (const c of snap.docChanges()) {
      const other = c.doc.id;
      if (c.type === 'removed') {
        this.rels.delete(other);
        if (!first) this.out({ t: 'RELATIONSHIP_REMOVE', d: { userId: other } });
        continue;
      }
      const d = c.doc.data();
      const rel: Relationship = { userId: other, type: d.type, since: num(d.since) };
      this.rels.set(other, rel);
      if (!first) void this.userById(other).then((user) => user && this.out({ t: 'RELATIONSHIP_UPDATE', d: { relationship: rel, user } }));
    }
  }

  private async onServers(snap: QuerySnapshot, first: boolean) {
    const waits: Promise<void>[] = [];
    for (const c of snap.docChanges()) {
      const id = c.doc.id;
      if (c.type === 'removed') {
        this.servers.delete(id);
        this.unwatchServer(id);
        if (!first) this.out({ t: 'SERVER_DELETE', d: { id } });
        continue;
      }
      const s = normServer(id, c.doc.data());
      const prev = this.servers.get(id);
      this.servers.set(id, s);
      if (c.type === 'added' || !prev) {
        waits.push(
          this.watchServer(id).then(async () => {
            if (first) return;
            const users = (await Promise.all(s.memberIds.map((m) => this.userById(m)))).filter((x): x is User => !!x);
            this.out({ t: 'SERVER_CREATE', d: { server: this.servers.get(id) ?? s, channels: this.serverChannels(id), users } });
            this.recomputeVoice();
          }),
        );
        continue;
      }
      for (const m of s.memberIds) {
        if (!prev.memberIds.includes(m)) void this.userById(m).then((user) => user && this.out({ t: 'SERVER_MEMBER_ADD', d: { serverId: id, user } }));
      }
      for (const m of prev.memberIds) if (!s.memberIds.includes(m)) this.out({ t: 'SERVER_MEMBER_REMOVE', d: { serverId: id, userId: m } });
      this.out({ t: 'SERVER_UPDATE', d: s });
      this.recomputeVoice();
    }
    await Promise.all(waits);
  }

  private serverChannels(serverId: ID): Channel[] {
    return [...this.channels.values()].filter((c) => c.serverId === serverId);
  }

  private watchServer(sid: ID): Promise<void> {
    if (this.serverChannelUnsubs.has(sid)) return Promise.resolve();
    return new Promise((resolve) => {
      let first = true;
      const done = () => {
        if (first) {
          first = false;
          resolve();
        }
      };
      const un = this.resilient(
        collection(this.fs, 'servers', sid, 'channels'),
        (snap) => {
          for (const c of snap.docChanges()) {
            const id = c.doc.id;
            if (c.type === 'removed') {
              this.channels.delete(id);
              this.unwatchChannel(id);
              if (!first) this.out({ t: 'CHANNEL_DELETE', d: { id, serverId: sid } });
              continue;
            }
            const ch = normChannel(id, c.doc.data(), sid);
            const existed = this.channels.has(id);
            this.channels.set(id, ch);
            if (this.ready) this.watchChannel(ch);
            if (!first) this.out(existed ? { t: 'CHANNEL_UPDATE', d: ch } : { t: 'CHANNEL_CREATE', d: { channel: ch } });
          }
          done();
        },
        'channels',
        done,
      );
      this.serverChannelUnsubs.set(sid, un);
    });
  }

  private unwatchServer(sid: ID) {
    this.serverChannelUnsubs.get(sid)?.();
    this.serverChannelUnsubs.delete(sid);
    for (const c of this.serverChannels(sid)) {
      this.unwatchChannel(c.id);
      this.channels.delete(c.id);
    }
  }

  private onDMs(snap: QuerySnapshot, first: boolean) {
    for (const c of snap.docChanges()) {
      const id = c.doc.id;
      if (c.type === 'removed') {
        this.channels.delete(id);
        this.unwatchChannel(id);
        if (!first) this.out({ t: 'CHANNEL_DELETE', d: { id, serverId: null } });
        continue;
      }
      const ch = normChannel(id, c.doc.data(), null);
      const existed = this.channels.has(id);
      this.channels.set(id, ch);
      if (this.ready) this.watchChannel(ch);
      if (first) continue;
      if (existed) this.out({ t: 'CHANNEL_UPDATE', d: ch });
      else
        void Promise.all(ch.recipientIds.map((r) => this.userById(r))).then((users) =>
          this.out({ t: 'CHANNEL_CREATE', d: { channel: ch, users: users.filter((x): x is User => !!x) } }),
        );
    }
  }

  /** New/edited/deleted messages (after we connected) and typing for one channel. */
  private watchChannel(ch: Channel) {
    if (ch.type === 'voice' || this.channelUnsubs.has(ch.id)) return;
    const unMessages = this.resilient(
      query(this.msgs(ch), where('createdAt', '>', this.readyAt)),
      (snap) => {
        for (const c of snap.docChanges()) {
          if (c.type === 'removed') this.out({ t: 'MESSAGE_DELETE', d: { id: c.doc.id, channelId: ch.id } });
          else this.out({ t: c.type === 'added' ? 'MESSAGE_CREATE' : 'MESSAGE_UPDATE', d: normMessage(c.doc.id, c.doc.data(), ch.id) });
        }
      },
      'messages',
    );
    if (isBotChannel(ch.id)) {
      this.channelUnsubs.set(ch.id, unMessages);
      return;
    }
    const unTyping = onValue(
      dbRef(this.db, `typing/${ch.id}`),
      (snap) => {
        const v = (snap.val() ?? {}) as Record<ID, number>;
        for (const [uid, at] of Object.entries(v)) {
          const key = `${ch.id}:${uid}`;
          if (uid === this.uid || this.typingSeen.get(key) === at || this.now() - at > 8000) continue;
          this.typingSeen.set(key, at);
          this.out({ t: 'TYPING_START', d: { channelId: ch.id, userId: uid } });
        }
      },
      () => {},
    );
    this.channelUnsubs.set(ch.id, () => {
      unMessages();
      unTyping();
    });
  }

  private unwatchChannel(id: ID) {
    this.channelUnsubs.get(id)?.();
    this.channelUnsubs.delete(id);
    this.focusUnsubs.get(id)?.();
    this.focusUnsubs.delete(id);
  }

  private onPresence(v: Record<string, unknown>) {
    const next = new Set(Object.keys(v));
    if (this.uid) next.add(this.uid);
    const changed = new Set<ID>();
    for (const id of next) if (!this.connected.has(id)) changed.add(id);
    for (const id of this.connected) if (!next.has(id)) changed.add(id);
    this.connected = next;
    this.emitUsers(changed);
  }

  private onStatusSettings(v: Record<string, unknown>) {
    const changed = new Set<ID>();
    for (const [id, s] of Object.entries(v)) {
      const val = (['online', 'idle', 'dnd', 'offline'] as const).includes(s as PublicStatus) ? (s as PublicStatus) : 'online';
      if (this.statusOf.get(id) !== val) changed.add(id);
      this.statusOf.set(id, val);
    }
    this.emitUsers(changed);
  }

  private emitUsers(ids: Set<ID>) {
    for (const id of ids) {
      const d = this.userDocs.get(id);
      if (d) this.out({ t: 'USER_UPDATE', d: this.pub(d) });
    }
  }

  private onVoice(v: Record<string, unknown>) {
    const raw: Record<ID, VoiceState> = {};
    for (const [uid, s] of Object.entries(v)) {
      const n = normVoice(uid, s as Record<string, unknown>);
      if (n) raw[uid] = n;
    }
    this.voiceRaw = raw;
    this.recomputeVoice();
  }

  /** Only surface voice states of people allowed in that channel, so nobody can sneak into a call. */
  private recomputeVoice(silent = false) {
    const next = new Map<ID, VoiceState>();
    for (const [uid, s] of Object.entries(this.voiceRaw)) if (this.canBeIn(uid, s.channelId)) next.set(uid, s);
    if (!silent) {
      for (const [uid, s] of next) {
        const prev = this.voice.get(uid);
        if (!prev || JSON.stringify(prev) !== JSON.stringify(s)) this.out({ t: 'VOICE_STATE_UPDATE', d: { userId: uid, state: s } });
      }
      for (const uid of this.voice.keys()) if (!next.has(uid)) this.out({ t: 'VOICE_STATE_UPDATE', d: { userId: uid, state: null } });
    }
    this.voice = next;
  }

  /** Call signalling and ringing arrive in a per-user RTDB inbox. */
  private listenInbox(uid: ID) {
    const un = onChildAdded(dbRef(this.db, `inbox/${uid}`), (snap) => {
      const v = snap.val() as { t?: string; from?: ID; at?: number; d?: Record<string, unknown> } | null;
      void remove(snap.ref).catch(() => {});
      if (!v?.from || !v.d || this.now() - (v.at ?? 0) > 60_000) return;
      const from = v.from;
      const channelId = String(v.d.channelId ?? '');
      void this.ensureDM(channelId).then(() => {
        if (!this.canBeIn(from, channelId) || !this.canBeIn(uid, channelId)) return;
        if (v.t === 'CALL_RING') this.out({ t: 'CALL_RING', d: { channelId, callerId: from } });
        if (v.t === 'CALL_SIGNAL') this.out({ t: 'CALL_SIGNAL', d: { ...(v.d as unknown as CallSignal), from, to: uid } });
      });
    });
    this.unsubs.push(un);
  }

  // ── read state (red numbers for DMs, also on the app icon) ──

  private onReads(uid: ID, snap: QuerySnapshot, first: boolean) {
    for (const c of snap.docChanges()) {
      const at = num(c.doc.data().at);
      if (c.doc.id === '_base') {
        this.readBase = at;
        continue;
      }
      if (c.type === 'removed' || at <= (this.reads.get(c.doc.id) ?? 0)) continue;
      this.reads.set(c.doc.id, at);
      // Read on another device: clear it here too. (Our own writes are already applied.)
      if (!first && !c.doc.metadata.hasPendingWrites) this.out({ t: 'READ_STATE', d: { channelId: c.doc.id, at } });
    }
    if (first && !this.readBase) {
      // First time: everything before now counts as read.
      this.readBase = this.readyAt;
      void setDoc(doc(this.fs, 'userPrivate', uid, 'reads', '_base'), { at: this.readyAt }).catch(() => {});
    }
  }

  readonly readState: ReadState = {
    unreadCounts: async () => {
      const uid = this.requireUid();
      const upTo = this.readyAt; // newer messages arrive live and are counted as they come
      const counts: Record<ID, number> = {};
      await Promise.all(
        [...this.channels.values()].map(async (ch) => {
          if (ch.serverId !== null || ch.recipientIds.some((r) => r !== uid && this.rels.get(r)?.type === 'blocked')) return;
          const since = this.reads.get(ch.id) ?? this.readBase;
          if (!since || ch.lastMessageAt <= since) return;
          try {
            const snap = await getDocs(query(this.msgs(ch), where('createdAt', '>', since), where('createdAt', '<=', upTo), orderBy('createdAt', 'desc'), limit(100)));
            const n = snap.docs.filter((d) => d.data().authorId !== uid && d.data().kind !== 'system').length;
            if (n) counts[ch.id] = n;
          } catch (err) {
            console.warn('[firebase] unread count', ch.id, err);
          }
        }),
      );
      return counts;
    },
    markRead: (channelId, newest) => {
      const ch = this.channels.get(channelId);
      if (!this.uid || !ch || ch.serverId !== null || !this.readBase) return;
      if ((this.reads.get(channelId) ?? this.readBase) >= newest) return; // already saved
      // Messages carry the sender's clock, so save whichever is later.
      const at = Math.max(Date.now(), newest);
      this.reads.set(channelId, at);
      void setDoc(doc(this.fs, 'userPrivate', this.uid, 'reads', channelId), { at }).catch((err) => console.warn('[firebase] mark read', err));
    },
  };

  /** A ring can beat the DM listener; fetch the DM if we don't have it yet. */
  private async ensureDM(channelId: ID) {
    if (this.channels.has(channelId) || !channelId.startsWith('dm_')) return;
    const snap = await getDoc(doc(this.fs, 'dms', channelId)).catch(() => null);
    if (!snap?.exists()) return;
    const ch = normChannel(channelId, snap.data(), null);
    this.channels.set(channelId, ch);
    this.watchChannel(ch);
    const users = (await Promise.all(ch.recipientIds.map((r) => this.userById(r)))).filter((x): x is User => !!x);
    this.out({ t: 'CHANNEL_CREATE', d: { channel: ch, users } });
  }

  // ── users ─────────────────────────────────────────────

  async updateMe(patch: ProfilePatch): Promise<Me> {
    const uid = this.requireUid();
    const cur = this.myDoc();
    const lim = limitsFor(cur.premium, isLila(cur));
    const userPatch: Partial<UserDoc> = {};
    if (patch.displayName !== undefined) {
      const v = patch.displayName.trim();
      if (!v) throw new ApiError('Display name cannot be empty');
      if (v.length > 32) throw new ApiError('Display name must be 32 characters or fewer');
      userPatch.displayName = v;
    }
    if (patch.bio !== undefined) {
      if (patch.bio.length > 190) throw new ApiError('Bio must be 190 characters or fewer');
      userPatch.bio = patch.bio;
    }
    if (patch.pronouns !== undefined) {
      if (patch.pronouns.length > 40) throw new ApiError('Pronouns must be 40 characters or fewer');
      userPatch.pronouns = patch.pronouns;
    }
    if (patch.customStatus !== undefined) {
      if (patch.customStatus.length > 128) throw new ApiError('Custom status is too long');
      userPatch.customStatus = patch.customStatus;
    }
    if (patch.accentColor !== undefined) userPatch.accentColor = patch.accentColor.slice(0, 32);
    if (patch.avatarUrl !== undefined) {
      if (patch.avatarUrl?.startsWith('data:image/gif') && !lim.animatedAvatar) throw new ApiError(`Animated avatars are a ${PREMIUM_NAME} perk`);
      if ((patch.avatarUrl?.length ?? 0) > 700_000) throw new ApiError('That avatar is too big');
      userPatch.avatarUrl = patch.avatarUrl;
    }
    if (patch.bannerUrl !== undefined) {
      if (patch.bannerUrl && !lim.banner) throw new ApiError(`Profile banners are a ${PREMIUM_NAME} perk`);
      if ((patch.bannerUrl?.length ?? 0) > 700_000) throw new ApiError('That banner is too big');
      userPatch.bannerUrl = patch.bannerUrl;
    }
    if (patch.themeColors !== undefined) {
      if (patch.themeColors && !lim.profileTheme) throw new ApiError(`Profile themes are a ${PREMIUM_NAME} perk`);
      userPatch.themeColors = patch.themeColors;
    }
    if (patch.onboarded !== undefined) userPatch.onboarded = patch.onboarded;

    const userRef = doc(this.fs, 'users', uid);
    const newName = patch.username?.trim().toLowerCase();
    await this.guard(async () => {
      if (newName !== undefined && newName !== cur.username) {
        const err = validateUsername(newName);
        if (err) throw new ApiError(err);
        await runTransaction(this.fs, async (tx) => {
          const claim = await tx.get(doc(this.fs, 'usernames', newName));
          if (claim.exists() && claim.data().uid !== uid) throw new ApiError('That username is already taken');
          tx.set(doc(this.fs, 'usernames', newName), { uid });
          if (cur.username) tx.delete(doc(this.fs, 'usernames', cur.username));
          tx.update(userRef, { ...userPatch, username: newName });
        });
      } else if (Object.keys(userPatch).length) {
        await updateDoc(userRef, userPatch);
      }
      if (patch.status !== undefined && patch.status !== this.priv?.status) {
        await updateDoc(doc(this.fs, 'userPrivate', uid), { status: patch.status });
        this.priv = { email: this.priv?.email ?? '', status: patch.status };
        await dbSet(dbRef(this.db, `status/${uid}`), this.publicStatus());
      }
    });
    const d = { ...this.myDoc(), ...userPatch, ...(newName ? { username: newName } : {}) };
    this.userDocs.set(uid, d);
    return this.me();
  }

  async checkUsername(username: string) {
    const name = username.trim().toLowerCase();
    const err = validateUsername(name);
    if (err) return { available: false, reason: err };
    const snap = await this.guard(() => getDoc(doc(this.fs, 'usernames', name)));
    return snap.exists() && snap.data().uid !== this.uid ? { available: false, reason: 'That username is already taken' } : { available: true };
  }

  async getUser(id: ID): Promise<User> {
    const u = await this.userById(id);
    if (!u) throw new ApiError('Unknown user', 404);
    return u;
  }

  async uploadFile(file: File | Blob, purpose: UploadPurpose): Promise<Attachment> {
    const uid = this.requireUid();
    const lim = limitsFor(this.myDoc().premium, isLila(this.myDoc()));
    if (!config.firebaseStorage) return inlineUpload(file, purpose, lim, { maxRawBytes: 500 * 1024, maxGifBytes: 500 * 1024 });

    if (file.size > lim.maxUploadBytes) throw new ApiError(`Files can be up to ${Math.round(lim.maxUploadBytes / (1 << 20))} MB on your plan`);
    const name = file instanceof File ? file.name : `${purpose}.bin`;
    let blob: Blob = file;
    let contentType = file.type || 'application/octet-stream';
    let width: number | undefined;
    let height: number | undefined;
    if (contentType.startsWith('image/') && purpose !== 'attachment' && !(contentType === 'image/gif' && lim.animatedAvatar)) {
      const box = purpose === 'banner' ? [1500, 600] : [512, 512];
      const out = await compressImage(file, box[0], box[1]);
      blob = await (await fetch(out.dataUrl)).blob();
      contentType = 'image/webp';
      ({ width, height } = out);
    } else if (contentType.startsWith('image/')) {
      const url = URL.createObjectURL(file);
      ({ width, height } = await imageSize(url).catch(() => ({ width: undefined, height: undefined })));
      URL.revokeObjectURL(url);
    }
    const safe = name.replace(/[^\w.\-]+/g, '_').slice(-80);
    const r = storageRef(getStorage(this.app), `uploads/${uid}/${newId()}/${safe}`);
    await this.guard(() => uploadBytes(r, blob, { contentType }));
    const url = await getDownloadURL(r);
    return { id: newId(), url, name, size: blob.size, contentType, width, height };
  }

  // ── servers ───────────────────────────────────────────

  async createServer(input: { name: string; iconUrl?: string | null }): Promise<Server> {
    const uid = this.requireUid();
    const name = input.name.trim();
    if (name.length < 2 || name.length > 100) throw new ApiError('Server name must be 2–100 characters');
    const sref = doc(collection(this.fs, 'servers'));
    const server: Server = { id: sref.id, name, iconUrl: input.iconUrl ?? null, ownerId: uid, memberIds: [uid], createdAt: Date.now() };
    const tref = doc(collection(sref, 'channels'));
    const vref = doc(collection(sref, 'channels'));
    const batch = writeBatch(this.fs);
    batch.set(sref, server);
    batch.set(tref, { id: tref.id, type: 'text', serverId: sref.id, name: 'general', topic: '', position: 0, recipientIds: [], lastMessageAt: 0 });
    batch.set(vref, { id: vref.id, type: 'voice', serverId: sref.id, name: 'General', topic: '', position: 1, recipientIds: [], lastMessageAt: 0 });
    await this.guard(() => batch.commit());
    return server;
  }

  async updateServer(id: ID, patch: { name?: string; iconUrl?: string | null }): Promise<Server> {
    const s = this.ownedServer(id);
    const next: Partial<Server> = {};
    if (patch.name !== undefined) {
      const name = patch.name.trim();
      if (name.length < 2 || name.length > 100) throw new ApiError('Server name must be 2–100 characters');
      next.name = name;
    }
    if (patch.iconUrl !== undefined) next.iconUrl = patch.iconUrl;
    await this.guard(() => updateDoc(doc(this.fs, 'servers', id), next));
    return { ...s, ...next };
  }

  private async deleteMessagesOf(ch: Channel) {
    for (;;) {
      const snap = await getDocs(query(this.msgs(ch), limit(400)));
      if (snap.empty) return;
      const batch = writeBatch(this.fs);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }

  async deleteServer(id: ID) {
    const uid = this.requireUid();
    this.ownedServer(id);
    await this.guard(async () => {
      for (const c of this.serverChannels(id)) {
        if (c.type === 'text') await this.deleteMessagesOf(c);
        await deleteDoc(this.chRef(c));
      }
      const invites = await getDocs(query(collection(this.fs, 'invites'), where('createdBy', '==', uid), where('serverId', '==', id)));
      await Promise.all(invites.docs.map((d) => deleteDoc(d.ref)));
      await deleteDoc(doc(this.fs, 'servers', id));
    });
  }

  async leaveServer(id: ID) {
    const uid = this.requireUid();
    const s = this.servers.get(id);
    if (!s) throw new ApiError('Unknown server', 404);
    if (s.ownerId === uid) throw new ApiError('You own this server — delete it instead.');
    if (this.myVoice?.serverId === id) this.updateVoiceState({ channelId: null, muted: false, deafened: false, video: false, screen: false });
    await this.guard(() => updateDoc(doc(this.fs, 'servers', id), { memberIds: arrayRemove(uid) }));
  }

  async kickMember(serverId: ID, userId: ID, opts: { announceIn?: ID } = {}) {
    this.ownedServer(serverId);
    if (userId === this.uid) throw new ApiError("You can't kick yourself");
    if (!this.servers.get(serverId)?.memberIds.includes(userId)) throw new ApiError("They aren't in this server.");
    await this.guard(() => updateDoc(doc(this.fs, 'servers', serverId), { memberIds: arrayRemove(userId) }));
    await this.announce(opts.announceIn, `kicked ${await this.nameOf(userId)} from the server.`);
  }

  async banMember(serverId: ID, userId: ID, opts: { announceIn?: ID } = {}) {
    this.ownedServer(serverId);
    if (userId === this.uid) throw new ApiError("You can't ban yourself");
    if (this.servers.get(serverId)?.bannedIds?.includes(userId)) throw new ApiError("They're already banned.");
    await this.guard(() => updateDoc(doc(this.fs, 'servers', serverId), { memberIds: arrayRemove(userId), bannedIds: arrayUnion(userId) }));
    await this.announce(opts.announceIn, `banned ${await this.nameOf(userId)} from the server.`);
  }

  async unbanMember(serverId: ID, userId: ID) {
    this.ownedServer(serverId);
    if (!this.servers.get(serverId)?.bannedIds?.includes(userId)) throw new ApiError("They aren't banned here.");
    await this.guard(() => updateDoc(doc(this.fs, 'servers', serverId), { bannedIds: arrayRemove(userId) }));
  }

  private async nameOf(userId: ID) {
    const u = await this.userById(userId).catch(() => null);
    return u ? `${u.displayName} (@${u.username})` : 'someone';
  }

  /** A "<you> kicked X" line in a text channel. */
  private async announce(channelId: ID | undefined, line: string) {
    const ch = channelId ? this.channels.get(channelId) : undefined;
    if (ch?.type === 'text') await this.postMessage(ch, line, 'system').catch(() => {});
  }

  async createInvite(serverId: ID) {
    const uid = this.requireUid();
    if (!this.servers.has(serverId)) throw new ApiError('Unknown server', 404);
    if (this.servers.get(serverId)?.private) throw new ApiError('Private chats are joined with codes from the developer panel.');
    return this.guard(async () => {
      const existing = await getDocs(query(collection(this.fs, 'invites'), where('createdBy', '==', uid), where('serverId', '==', serverId), limit(1)));
      if (!existing.empty) return existing.docs[0].id;
      const code = inviteCode();
      await setDoc(doc(this.fs, 'invites', code), { serverId, createdBy: uid, createdAt: Date.now() });
      return code;
    });
  }

  async joinServer(raw: string): Promise<Server> {
    const uid = this.requireUid();
    const code = parseInviteCode(raw);
    if (!code) throw new ApiError('Enter an invite code');
    return this.guard(async () => {
      const inv = await getDoc(doc(this.fs, 'invites', code));
      if (!inv.exists()) throw new ApiError('That invite is invalid or has expired', 404);
      const invData = inv.data();
      if (invData.expiresAt != null && num(invData.expiresAt) <= Date.now()) throw new ApiError('That code has expired.');
      if (Array.isArray(invData.allowedUids) && invData.allowedUids.length && !invData.allowedUids.includes(uid)) {
        throw new ApiError("That code is for someone else's account.");
      }
      const sid = text(invData.serverId);
      const already = this.servers.has(sid);
      await updateDoc(doc(this.fs, 'servers', sid), { memberIds: arrayUnion(uid), joinInvite: `${code}:${uid}` });
      const snap = await getDoc(doc(this.fs, 'servers', sid));
      const server = normServer(sid, snap.data() ?? {});
      if (!already) {
        const chans = await getDocs(collection(this.fs, 'servers', sid, 'channels'));
        const firstText = chans.docs
          .map((d) => normChannel(d.id, d.data(), sid))
          .filter((c) => c.type === 'text')
          .sort((a, b) => a.position - b.position)[0];
        if (firstText) await this.postMessage(firstText, '', 'system').catch(() => {});
      }
      return server;
    }, "Couldn't join that server.");
  }

  async listMembers(serverId: ID): Promise<User[]> {
    const s = this.servers.get(serverId);
    if (!s) throw new ApiError('Unknown server', 404);
    return (await Promise.all(s.memberIds.map((m) => this.userById(m)))).filter((x): x is User => !!x);
  }

  // ── channels ──────────────────────────────────────────

  async createChannel(serverId: ID, input: { name: string; type: 'text' | 'voice'; topic?: string }): Promise<Channel> {
    this.ownedServer(serverId);
    const name = input.type === 'text' ? slugChannelName(input.name) : input.name.trim().slice(0, 100);
    if (!name) throw new ApiError('Give the channel a name');
    const ref = doc(collection(this.fs, 'servers', serverId, 'channels'));
    const position = this.serverChannels(serverId).reduce((m, c) => Math.max(m, c.position), -1) + 1;
    const ch: Channel = { id: ref.id, type: input.type, serverId, name, topic: input.topic?.trim() ?? '', position, recipientIds: [], lastMessageAt: 0 };
    await this.guard(() => setDoc(ref, ch));
    return ch;
  }

  async updateChannel(id: ID, patch: { name?: string; topic?: string }): Promise<Channel> {
    const ch = this.ch(id);
    if (!ch.serverId) throw new ApiError("DMs can't be renamed");
    this.ownedServer(ch.serverId);
    const next: Partial<Channel> = {};
    if (patch.name !== undefined) {
      const name = ch.type === 'text' ? slugChannelName(patch.name) : patch.name.trim();
      if (!name) throw new ApiError('Give the channel a name');
      next.name = name;
    }
    if (patch.topic !== undefined) next.topic = patch.topic.trim().slice(0, 1024);
    await this.guard(() => updateDoc(this.chRef(ch), next));
    return { ...ch, ...next };
  }

  async deleteChannel(id: ID) {
    const ch = this.ch(id);
    if (!ch.serverId) throw new ApiError("DMs can't be deleted");
    this.ownedServer(ch.serverId);
    if (ch.type === 'text' && this.serverChannels(ch.serverId).filter((c) => c.type === 'text').length <= 1) {
      throw new ApiError('A server needs at least one text channel');
    }
    await this.guard(async () => {
      if (ch.type === 'text') await this.deleteMessagesOf(ch);
      await deleteDoc(this.chRef(ch));
    });
  }

  async openDM(userId: ID): Promise<Channel> {
    const uid = this.requireUid();
    if (userId === uid) throw new ApiError("You can't DM yourself");
    const id = `dm_${[uid, userId].sort().join('_')}`;
    const known = this.channels.get(id);
    if (known) return known;
    return this.guard(async () => {
      const ref = doc(this.fs, 'dms', id);
      const snap = await getDoc(ref);
      let ch: Channel;
      if (snap.exists()) ch = normChannel(id, snap.data(), null);
      else {
        ch = { id, type: 'dm', serverId: null, name: '', topic: '', position: 0, recipientIds: [uid, userId], lastMessageAt: 0 };
        await setDoc(ref, ch);
      }
      this.channels.set(id, ch);
      if (this.ready) this.watchChannel(ch);
      return ch;
    });
  }

  // ── messages ──────────────────────────────────────────

  private async postMessage(ch: Channel, content: string, kind: MessageKind, extra: Partial<Message> = {}, authorId?: ID): Promise<Message> {
    const uid = this.requireUid();
    const ref = doc(this.msgs(ch));
    const msg: Message = {
      id: ref.id,
      channelId: ch.id,
      authorId: authorId ?? uid,
      content,
      kind,
      createdAt: Date.now(),
      editedAt: null,
      replyToId: null,
      attachments: [],
      reactions: [],
      ...extra,
    };
    const batch = writeBatch(this.fs);
    batch.set(ref, msg);
    if (!isBotChannel(ch.id)) batch.update(this.chRef(ch), { lastMessageAt: msg.createdAt });
    await batch.commit();
    return msg;
  }

  async getMessages(channelId: ID, opts: { before?: ID; limit?: number } = {}): Promise<Message[]> {
    const ch = this.ch(channelId);
    const n = Math.min(opts.limit ?? PAGE, 100);
    if (opts.before) {
      return this.guard(async () => {
        const cursor = await getDoc(doc(this.msgs(ch), opts.before!));
        if (!cursor.exists()) return [];
        const snap = await getDocs(query(this.msgs(ch), orderBy('createdAt', 'desc'), startAfter(cursor), limit(n)));
        return snap.docs.map((d) => normMessage(d.id, d.data(), ch.id)).reverse();
      });
    }
    // The newest page, kept live so edits, reactions and deletes show up.
    const t0 = this.now() + 1000;
    this.focusUnsubs.get(ch.id)?.();
    return new Promise((resolve, reject) => {
      let resolved = false;
      let latest: QuerySnapshot | null = null;
      const finish = (snap: QuerySnapshot) => {
        resolved = true;
        clearTimeout(soft);
        clearTimeout(hard);
        resolve(snap.docs.map((d) => normMessage(d.id, d.data(), ch.id)).reverse());
      };
      // Offline or slow: use what the local cache has; give up if we never hear anything.
      const soft = setTimeout(() => !resolved && latest && finish(latest), 4000);
      const hard = setTimeout(() => {
        if (resolved) return;
        if (latest) return finish(latest);
        resolved = true;
        reject(new ApiError("Couldn't load messages for this channel. Check your connection.", 0));
      }, 12_000);
      const un = this.resilient(
        query(this.msgs(ch), where('createdAt', '<=', t0), orderBy('createdAt', 'desc'), limit(n)),
        (snap) => {
          if (!resolved) {
            latest = snap;
            if (snap.metadata.fromCache && navigator.onLine) return; // wait for the server's answer
            finish(snap);
            return;
          }
          // Older docs sliding into the window show up as "added": ignore those.
          for (const c of snap.docChanges()) {
            if (c.type === 'modified') this.out({ t: 'MESSAGE_UPDATE', d: normMessage(c.doc.id, c.doc.data(), ch.id) });
            if (c.type === 'removed') this.out({ t: 'MESSAGE_DELETE', d: { id: c.doc.id, channelId: ch.id } });
          }
        },
        'history',
        undefined,
        true,
      );
      this.focusUnsubs.set(ch.id, un);
    });
  }

  async sendMessage(channelId: ID, input: { content: string; replyToId?: ID | null; attachments?: Attachment[]; nonce: string }): Promise<Message> {
    const ch = this.ch(channelId);
    if (ch.type === 'voice') throw new ApiError("You can't send messages in a voice channel");
    const content = input.content.trim();
    const attachments = input.attachments ?? [];
    if (!content && attachments.length === 0) throw new ApiError('Message is empty');
    const lim = limitsFor(this.myDoc().premium, isLila(this.myDoc()));
    if (content.length > lim.maxMessageLength) {
      throw new ApiError(`Messages can be up to ${lim.maxMessageLength.toLocaleString()} characters${lim.maxMessageLength < 4000 ? ` (4,000 with ${PREMIUM_NAME})` : ''}`);
    }
    const inlineBytes = attachments.reduce((sum, a) => sum + (a.url.startsWith('data:') ? a.url.length : 0), 0);
    if (inlineBytes > 900_000) throw new ApiError('Those attachments are too big to send together. Try fewer images per message.');
    if (isBotChannel(ch.id)) {
      const mine = await this.guard(() => this.postMessage(ch, content, 'default', { replyToId: input.replyToId ?? null, attachments, nonce: input.nonce }));
      // Carl answers here. PULSE is run by the app (src/state/pulse.ts), because it needs your approvals.
      if (ch.id === CARL_CHANNEL_ID) void this.carlReply(ch);
      return mine;
    }
    return this.guard(
      () => this.postMessage(ch, content, 'default', { replyToId: input.replyToId ?? null, attachments, nonce: input.nonce }),
      ch.serverId === null ? "Your message couldn't be delivered. You may have been blocked." : "You can't send messages here.",
    );
  }

  async editMessage(channelId: ID, messageId: ID, content: string): Promise<Message> {
    const ch = this.ch(channelId);
    const next = content.trim();
    if (!next) throw new ApiError('Message is empty');
    const lim = limitsFor(this.myDoc().premium, isLila(this.myDoc()));
    if (next.length > lim.maxMessageLength) throw new ApiError(`Messages can be up to ${lim.maxMessageLength} characters`);
    const ref = doc(this.msgs(ch), messageId);
    return this.guard(async () => {
      await updateDoc(ref, { content: next, editedAt: Date.now() });
      const snap = await getDoc(ref);
      return normMessage(messageId, snap.data() ?? {}, ch.id);
    }, 'You can only edit your own messages');
  }

  async deleteMessage(channelId: ID, messageId: ID) {
    const ch = this.ch(channelId);
    await this.guard(() => deleteDoc(doc(this.msgs(ch), messageId)), "You can't delete that message");
  }

  private async react(channelId: ID, messageId: ID, emoji: string, add: boolean) {
    const uid = this.requireUid();
    const ref = doc(this.msgs(this.ch(channelId)), messageId);
    await this.guard(() =>
      runTransaction(this.fs, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new ApiError('Unknown message', 404);
        const reactions = normMessage(messageId, snap.data(), channelId).reactions.map((r) => ({ ...r, userIds: [...r.userIds] }));
        let r = reactions.find((x) => x.emoji === emoji);
        if (add) {
          if (!r) {
            if (reactions.length >= 20) throw new ApiError('Too many reactions on this message');
            r = { emoji, userIds: [] };
            reactions.push(r);
          }
          if (!r.userIds.includes(uid)) r.userIds.push(uid);
        } else if (r) {
          r.userIds = r.userIds.filter((u) => u !== uid);
        }
        tx.update(ref, { reactions: reactions.filter((x) => x.userIds.length > 0) });
      }),
    );
  }

  addReaction(channelId: ID, messageId: ID, emoji: string) {
    return this.react(channelId, messageId, emoji, true);
  }

  removeReaction(channelId: ID, messageId: ID, emoji: string) {
    return this.react(channelId, messageId, emoji, false);
  }

  async sendTyping(channelId: ID) {
    if (isBotChannel(channelId)) return;
    const uid = this.requireUid();
    await dbSet(dbRef(this.db, `typing/${channelId}/${uid}`), serverTimestamp()).catch(() => {});
  }

  // ── friends ───────────────────────────────────────────

  async sendFriendRequest(username: string) {
    const uid = this.requireUid();
    const name = username.trim().replace(/^@/, '').toLowerCase();
    if (!name) throw new ApiError('Enter a username');
    const claim = await this.guard(() => getDoc(doc(this.fs, 'usernames', name)));
    if (!claim.exists()) throw new ApiError(NOT_FOUND, 404);
    const target = text(claim.data().uid);
    if (target === uid) throw new ApiError("You can't add yourself (but we love the confidence)");
    const mine = this.rels.get(target);
    if (mine?.type === 'friend') throw new ApiError("You're already friends with that user!");
    if (mine?.type === 'outgoing') throw new ApiError('You already sent them a request');
    if (mine?.type === 'blocked') throw new ApiError('You blocked this user. Unblock them first.');
    if (mine?.type === 'incoming') return this.acceptFriend(target);
    const since = Date.now();
    const batch = writeBatch(this.fs);
    batch.set(doc(this.fs, 'users', uid, 'relationships', target), { userId: target, type: 'outgoing', since });
    batch.set(doc(this.fs, 'users', target, 'relationships', uid), { userId: uid, type: 'incoming', since });
    await this.guard(() => batch.commit(), NOT_FOUND);
  }

  async acceptFriend(userId: ID) {
    const uid = this.requireUid();
    const since = Date.now();
    const batch = writeBatch(this.fs);
    batch.set(doc(this.fs, 'users', uid, 'relationships', userId), { userId, type: 'friend', since });
    batch.set(doc(this.fs, 'users', userId, 'relationships', uid), { userId: uid, type: 'friend', since });
    await this.guard(() => batch.commit(), 'That friend request is no longer there.');
  }

  private async theirsIsRemovable(userId: ID, uid: ID) {
    const theirs = await getDoc(doc(this.fs, 'users', userId, 'relationships', uid)).catch(() => null);
    return !!theirs?.exists() && theirs.data().type !== 'blocked';
  }

  async removeRelationship(userId: ID) {
    const uid = this.requireUid();
    const mine = this.rels.get(userId);
    await this.guard(async () => {
      const batch = writeBatch(this.fs);
      batch.delete(doc(this.fs, 'users', uid, 'relationships', userId));
      if (mine?.type !== 'blocked' && (await this.theirsIsRemovable(userId, uid))) batch.delete(doc(this.fs, 'users', userId, 'relationships', uid));
      await batch.commit();
    });
  }

  async blockUser(userId: ID) {
    const uid = this.requireUid();
    await this.guard(async () => {
      const batch = writeBatch(this.fs);
      batch.set(doc(this.fs, 'users', uid, 'relationships', userId), { userId, type: 'blocked', since: Date.now() });
      if (await this.theirsIsRemovable(userId, uid)) batch.delete(doc(this.fs, 'users', userId, 'relationships', uid));
      await batch.commit();
    });
  }

  // ── voice & calls ─────────────────────────────────────

  updateVoiceState(input: VoiceStateInput) {
    const uid = this.uid;
    if (!uid) return;
    const r = dbRef(this.db, `voice/${uid}`);
    if (!input.channelId) {
      this.myVoice = null;
      void onDisconnect(r).cancel().catch(() => {});
      void remove(r).catch(() => {});
      return;
    }
    const ch = this.ch(input.channelId);
    if (ch.type === 'text') throw new ApiError("That's not a voice channel");
    const joining = this.myVoice?.channelId !== ch.id;
    const state: VoiceState = {
      userId: uid,
      channelId: ch.id,
      serverId: ch.serverId,
      muted: input.muted,
      deafened: input.deafened,
      video: input.video,
      screen: input.screen,
      joinedAt: joining ? Date.now() : this.myVoice!.joinedAt,
    };
    this.myVoice = state;
    void onDisconnect(r)
      .remove()
      .then(() => dbSet(r, state))
      .catch((err) => console.warn('[firebase] voice state', err));

    if (joining && ch.serverId === null) {
      const others = ch.recipientIds.filter((x) => x !== uid);
      const busy = others.some((o) => this.voice.get(o)?.channelId === ch.id);
      if (!busy) {
        void this.postMessage(ch, '', 'call').catch(() => {});
        for (const o of others) void push(dbRef(this.db, `inbox/${o}`), { t: 'CALL_RING', from: uid, at: serverTimestamp(), d: { channelId: ch.id } }).catch(() => {});
      }
    }
  }

  sendSignal(signal: CallSignal) {
    const uid = this.uid;
    if (!uid) return;
    // RTDB rejects undefined values; JSON round-trip drops them.
    const d = JSON.parse(JSON.stringify({ ...signal, from: uid }));
    void push(dbRef(this.db, `inbox/${signal.to}`), { t: 'CALL_SIGNAL', from: uid, at: serverTimestamp(), d }).catch((err) => console.warn('[firebase] signal', err));
  }

  // ── CARL BOT (Gemini via Firebase AI Logic) ───────────

  private carlModels = new Map<string, GenerativeModel>();

  /** Everyone gets a private DM with each bot (Carl, PULSE and Overview). */
  private async addBotChats(uid: ID) {
    const bots = Object.entries(BOT_CHANNELS);
    await Promise.all(
      bots.map(async ([channelId, botId], i) => {
        let last = bots.length - i; // in that order until you talk to them
        try {
          const snap = await getDocs(query(collection(this.fs, 'users', uid, channelId), orderBy('createdAt', 'desc'), limit(1)));
          if (!snap.empty) last = num(snap.docs[0].data().createdAt) || last;
        } catch {
          /* rules not published yet; the bot still shows */
        }
        this.channels.set(channelId, { id: channelId, type: 'dm', serverId: null, name: '', topic: '', position: 0, recipientIds: [uid, botId], lastMessageAt: last });
      }),
    );
  }

  async postBotMessage(channelId: ID, content: string, extra: { search?: SearchInfo } = {}) {
    const botId = BOT_CHANNELS[channelId];
    if (!botId) throw new ApiError('Not a bot chat');
    const search = extra.search && (extra.search.sources.length || extra.search.html) ? { search: { sources: extra.search.sources.slice(0, 5), ...(extra.search.html && { html: extra.search.html.slice(0, 20_000) }) } } : {};
    await this.postMessage(this.ch(channelId), content.slice(0, 7800), 'default', search, botId);
  }

  readonly ai: AiTools = {
    generate: async ({ system, contents, tools }) => {
      const make = (model: string) =>
        getGenerativeModel(getAI(this.app, { backend: new GoogleAIBackend() }), {
          model,
          systemInstruction: system,
          tools: tools.length ? [{ functionDeclarations: tools as FunctionDeclaration[] }] : undefined,
          generationConfig: { maxOutputTokens: 1000, temperature: 0.4 },
        });
      try {
        const res = await this.askGemini(make, contents as Content[]);
        const r = res.response;
        let text = '';
        try {
          text = r.text().trim();
        } catch {
          /* only tool calls, or blocked */
        }
        const content = (r.candidates?.[0]?.content as AiContent | undefined) ?? { role: 'model', parts: [{ text }] };
        const calls = (r.functionCalls() ?? []).map((c) => ({ name: c.name, args: (c.args ?? {}) as Record<string, unknown> }));
        if (!text && !calls.length) throw new ApiError("I couldn't come up with an answer. Try saying it another way?");
        return { content: { role: 'model', parts: content.parts }, text, calls };
      } catch (err) {
        console.warn('[pulse]', err);
        if (err instanceof ApiError && err.status !== 0) throw err;
        throw new ApiError(carlTrouble(err));
      }
    },

    search: async (query) => {
      // Grounding with Google Search. It can't be mixed with function calling in one request,
      // so Overview calls this as a tool and gets the answer back.
      const make = (model: string) =>
        getGenerativeModel(getAI(this.app, { backend: new GoogleAIBackend() }), {
          model,
          tools: [{ googleSearch: {} }],
          systemInstruction: `Answer using Google Search. Be accurate and concise (under 200 words) and give dates for anything time-sensitive. Today is ${new Date().toDateString()}.`,
          generationConfig: { maxOutputTokens: 900, temperature: 0.2 },
        });
      try {
        const res = await this.askGemini(make, [{ role: 'user', parts: [{ text: query.slice(0, 500) }] }]);
        const r = res.response;
        const meta = r.candidates?.[0]?.groundingMetadata;
        let text = '';
        try {
          text = r.text().trim();
        } catch {
          /* blocked */
        }
        const seen = new Set<string>();
        const sources = (meta?.groundingChunks ?? [])
          .map((c) => c.web)
          .filter((w): w is { uri: string; title?: string } => !!w?.uri && /^https:\/\//.test(w.uri))
          .filter((w) => !seen.has(w.uri) && !!seen.add(w.uri))
          .map((w) => ({ title: (w.title || new URL(w.uri).hostname).slice(0, 120), uri: w.uri }));
        return { text: text || 'The search found nothing useful.', sources, html: meta?.searchEntryPoint?.renderedContent };
      } catch (err) {
        console.warn('[pulse] search', err);
        if (err instanceof ApiError && err.status !== 0) throw err;
        // Keep the status: 429 here usually means Google Search isn't on the project's plan.
        throw new ApiError(carlTrouble(err), aiStatus(err));
      }
    },
  };

  private carl(model: string): GenerativeModel {
    // Firebase AI Logic keeps the Gemini API key on Google's servers, inside the Firebase
    // project. It is never part of this website's code.
    let m = this.carlModels.get(model);
    if (!m) {
      m = getGenerativeModel(getAI(this.app, { backend: new GoogleAIBackend() }), {
        model,
        systemInstruction: CARL_SYSTEM_PROMPT,
        generationConfig: { maxOutputTokens: 800, temperature: 0.7 },
      });
      this.carlModels.set(model, m);
    }
    return m;
  }

  private askCarl(contents: Content[]) {
    return this.askGemini((m) => this.carl(m), contents);
  }

  /** Ask the main model; if it's slow, busy, retired or erroring, ask the fallback model. */
  private async askGemini(model: (name: string) => GenerativeModel, contents: Content[]) {
    try {
      return await withTimeout(model(CARL_MODEL).generateContent({ contents }), 25_000, 'Carl took too long to answer.');
    } catch (err) {
      const status = aiStatus(err);
      const slow = /took too long/.test(aiMessage(err));
      if (CARL_MODEL === CARL_FALLBACK_MODEL || !(slow || status === 404 || status === 429 || status >= 500)) throw err;
      console.warn('[carl] main model failed, trying the fallback', err);
      return await withTimeout(model(CARL_FALLBACK_MODEL).generateContent({ contents }), 45_000, 'Carl took too long to answer.');
    }
  }

  private async carlReply(ch: Channel) {
    const uid = this.requireUid();
    const typing = () => this.out({ t: 'TYPING_START', d: { channelId: CARL_CHANNEL_ID, userId: CARL_USER_ID } });
    typing();
    const timer = setInterval(typing, 5000);
    try {
      const snap = await getDocs(query(collection(this.fs, 'users', uid, 'carl'), orderBy('createdAt', 'desc'), limit(24)));
      const contents: Content[] = [];
      for (const d of snap.docs.reverse()) {
        const m = d.data();
        if (m.kind !== 'default' || typeof m.content !== 'string' || !m.content.trim()) continue;
        const role = m.authorId === CARL_USER_ID ? 'model' : 'user';
        const prev = contents[contents.length - 1];
        if (prev?.role === role) prev.parts.push({ text: m.content });
        else contents.push({ role, parts: [{ text: m.content }] });
      }
      while (contents[0]?.role === 'model') contents.shift(); // Gemini wants the user to speak first
      if (!contents.length) return;
      const res = await this.askCarl(contents);
      const asked = contents[contents.length - 1].parts.map((p) => ('text' in p ? p.text : '')).join(' ');
      const text = botText(res.response.text(), asked) || "Hmm, I'm not sure what to say to that.";
      await this.postMessage(ch, text.slice(0, 7800), 'default', {}, CARL_USER_ID);
    } catch (err) {
      console.warn('[carl]', err);
      await this.postMessage(ch, carlTrouble(err), 'default', {}, CARL_USER_ID).catch(() => {});
    } finally {
      clearInterval(timer);
    }
  }

  // ── email + password accounts ─────────────────────────

  async setPassword(password: string) {
    const u = this.auth.currentUser;
    if (!u) throw new AuthError();
    if (password.length < 8) throw new ApiError('Use at least 8 characters.');
    if (!u.email) throw new ApiError("Your Google account has no email address, so a password can't be added to it.");
    // updatePassword adds the "password" sign-in method to this same account (linking a separate
    // email credential is refused because the Google account already owns the email).
    await this.guard(() => updatePassword(u, password));
    await u.reload().catch(() => {});
    this.pendingPassword = password;
    if (this.uid) void this.ensurePasskey(this.uid).catch(() => {});
    if (this.ready) this.out({ t: 'ME_UPDATE', d: this.me() });
  }


  async signInWithEmail(email: string, password: string) {
    if (this.setupProblem) throw new ApiError(this.setupProblem);
    const cred = await this.guard(() => signInWithEmailAndPassword(this.auth, email.trim(), password));
    this.pendingPassword = password; // keeps passkey sign-in working after a password change
    this.uid = cred.user.uid;
  }

  async signInWithPasskey(raw: string) {
    if (this.setupProblem) throw new ApiError(this.setupProblem);
    const passkey = normalizePasskey(raw);
    if (passkey.length !== PASSKEY_LENGTH) throw new ApiError(`Passkeys are ${PASSKEY_LENGTH} letters and numbers.`);
    const wrong = "That passkey doesn't work. Check for typos, or sign in with your password.";
    const snap = await getDoc(doc(this.fs, 'passkeyLogins', await passkeyLoginId(passkey))).catch(() => null);
    if (!snap?.exists()) throw new ApiError(wrong);
    const d = snap.data();
    let password: string;
    try {
      password = await openPassword(passkey, { salt: text(d.salt), iv: text(d.iv), ct: text(d.ct) });
    } catch {
      throw new ApiError(wrong);
    }
    try {
      const cred = await signInWithEmailAndPassword(this.auth, text(d.email), password);
      this.uid = cred.user.uid;
    } catch (err) {
      const code = (err as { code?: string }).code ?? '';
      if (/wrong-password|invalid-credential|invalid-login/.test(code)) {
        throw new ApiError('Your password changed after this passkey was set up. Sign in with your password once, and your passkey works again.');
      }
      throw friendlyFirebaseError(err);
    }
  }

  async signUpWithEmail(email: string, password: string) {
    if (this.setupProblem) throw new ApiError(this.setupProblem);
    if (password.length < 8) throw new ApiError('Use at least 8 characters for your password.');
    const cred = await this.guard(() => createUserWithEmailAndPassword(this.auth, email.trim(), password));
    this.pendingPassword = password;
    this.uid = cred.user.uid;
  }

  async sendPasswordReset(email: string) {
    if (!email.trim()) throw new ApiError('Type your email address first.');
    await this.guard(() => sendPasswordResetEmail(this.auth, email.trim()));
  }

  // ── passkey (20 letters and numbers that work instead of your password) ──

  private passkeyRef(uid: ID) {
    return doc(this.fs, 'userPrivate', uid, 'secrets', 'passkey');
  }

  /** Every account gets a passkey. Once we know your password, the passkey can sign you in. */
  private async ensurePasskey(uid: ID) {
    const snap = await getDoc(this.passkeyRef(uid));
    let passkey = snap.exists() ? text(snap.data().passkey) : '';
    if (!passkey) {
      passkey = makePasskey();
      await setDoc(this.passkeyRef(uid), { passkey, loginId: await passkeyLoginId(passkey), createdAt: Date.now() });
    }
    const password = this.pendingPassword;
    this.pendingPassword = null;
    if (password && this.uid === uid) await this.lockPassword(uid, passkey, password);
  }

  private async lockPassword(uid: ID, passkey: string, password: string) {
    const email = this.auth.currentUser?.email;
    if (!email) return;
    const sealed: SealedPassword = await sealPassword(passkey, password);
    await setDoc(doc(this.fs, 'passkeyLogins', await passkeyLoginId(passkey)), { uid, email, ...sealed, v: 1, updatedAt: Date.now() });
  }

  readonly passkey = {
    /** Your passkey, and whether it can sign you in yet. */
    get: async (): Promise<{ passkey: string; canSignIn: boolean }> => {
      const uid = this.requireUid();
      let snap = await this.guard(() => getDoc(this.passkeyRef(uid)));
      if (!snap.exists()) {
        await this.ensurePasskey(uid);
        snap = await getDoc(this.passkeyRef(uid));
      }
      const d = snap.data() ?? {};
      const login = await getDoc(doc(this.fs, 'passkeyLogins', text(d.loginId))).catch(() => null);
      return { passkey: text(d.passkey), canSignIn: !!login?.exists() && login.data().uid === uid };
    },

    /** Type your password once so the passkey can sign you in. */
    turnOn: async (password: string) => {
      const uid = this.requireUid();
      const u = this.auth.currentUser;
      if (!u?.email) throw new ApiError('Your account has no email address, so a passkey can\'t sign you in.');
      if (!(u.providerData ?? []).some((p) => p.providerId === 'password')) throw new ApiError('Add a password to your account first (Settings → My Account).');
      try {
        await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, password));
      } catch {
        throw new ApiError("That isn't your password.");
      }
      const { passkey } = await this.passkey.get();
      await this.guard(() => this.lockPassword(uid, passkey, password));
    },

    /** A brand new passkey. The old one stops working right away. */
    regenerate: async (): Promise<string> => {
      const uid = this.requireUid();
      const old = await this.guard(() => getDoc(this.passkeyRef(uid)));
      const oldKey = old.exists() ? text(old.data().passkey) : '';
      const oldId = old.exists() ? text(old.data().loginId) : '';
      // Carry the sign-in over: unlock your password with the old passkey, lock it with the new one.
      let password: string | null = null;
      if (oldKey && oldId) {
        const login = await getDoc(doc(this.fs, 'passkeyLogins', oldId)).catch(() => null);
        if (login?.exists() && login.data().uid === uid) {
          const d = login.data();
          password = await openPassword(oldKey, { salt: text(d.salt), iv: text(d.iv), ct: text(d.ct) }).catch(() => null);
        }
        await deleteDoc(doc(this.fs, 'passkeyLogins', oldId)).catch(() => {});
      }
      const passkey = makePasskey();
      const loginId = await passkeyLoginId(passkey);
      await this.guard(() => setDoc(this.passkeyRef(uid), { passkey, loginId, createdAt: Date.now() }));
      if (password) await this.lockPassword(uid, passkey, password);
      return passkey;
    },
  };

  // ── Surge codes ───────────────────────────────────────

  async redeemCode(raw: string): Promise<{ tier: CodeTier }> {
    const uid = this.requireUid();
    const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 9 || code.length > 10) throw new ApiError('Codes are 9 or 10 letters and numbers.');
    return this.guard(async () => {
      const ref = doc(this.fs, 'accessCodes', code);
      const snap = await getDoc(ref);
      if (!snap.exists()) throw new ApiError("That code doesn't exist. Check for typos.");
      const c = snap.data();
      if (c.revoked === true) throw new ApiError('That code was cancelled.');
      if (c.usedBy) throw new ApiError(c.usedBy === uid ? "You've already used that code." : 'That code has already been used.');
      if (num(c.expiresAt) <= Date.now()) throw new ApiError('That code has expired.');
      if (Array.isArray(c.allowedUids) && c.allowedUids.length && !c.allowedUids.includes(uid)) throw new ApiError("That code is for someone else's account.");
      const now = Date.now();
      const batch = writeBatch(this.fs);
      batch.update(ref, { usedBy: uid, usedAt: now });
      if (c.tier === 'lila') {
        if (isLila(this.myDoc())) throw new ApiError(`You're already a ${LILA_NAME}. Save the code for someone else.`);
        batch.update(doc(this.fs, 'users', uid), { lilaSince: now, redeemedCode: code });
        await batch.commit();
        return { tier: 'lila' };
      }
      const tier: Exclude<PremiumTier, 'none'> = c.tier === 'full' ? 'full' : 'basic';
      batch.update(doc(this.fs, 'users', uid), { premium: tier, premiumSince: this.myDoc().premiumSince ?? now, redeemedCode: code });
      await batch.commit();
      return { tier };
    }, "That code can't be used.");
  }

  // ── developer panel ───────────────────────────────────

  private requireAdmin(): ID {
    const uid = this.requireUid();
    if (!this.adminDoc) throw new ApiError('Only the developer account can do this. SETUP.md explains how to mark your account as the developer.', 403);
    return uid;
  }

  private async uidsFor(usernames: string[]): Promise<ID[]> {
    const names = [...new Set(usernames.map((n) => n.trim().replace(/^@/, '').toLowerCase()).filter(Boolean))];
    const uids: ID[] = [];
    for (const name of names) {
      const snap = await getDoc(doc(this.fs, 'usernames', name));
      if (!snap.exists()) throw new ApiError(`No one has the username "${name}".`);
      uids.push(text(snap.data().uid));
    }
    return uids;
  }

  private checkCodeInput(count: number, length: number, expiresAt: number | null) {
    if (!Number.isInteger(count) || count < 1 || count > 50) throw new ApiError('Make between 1 and 50 codes at a time.');
    if (length !== 9 && length !== 10) throw new ApiError('Codes are 9 or 10 characters.');
    if (expiresAt !== null && expiresAt <= Date.now()) throw new ApiError('Pick an expiry date in the future.');
  }

  readonly dev: DevTools = {
    checkSecretCode: async (digits: string) => {
      if (!this.adminDoc) return false;
      const uid = this.requireUid();
      // Firebase only accepts this write if `code` equals the secret in /config/dev, which no
      // browser can read. A refusal just means "not the code".
      try {
        await addDoc(collection(this.fs, 'admins', uid, 'unlocks'), { code: digits, at: Date.now() });
        return true;
      } catch (err) {
        if ((err as { code?: string }).code === 'permission-denied') return false;
        throw err;
      }
    },

    generateSurgeCodes: async ({ tier, expiresAt, count, length, usernames }) => {
      const uid = this.requireAdmin();
      this.checkCodeInput(count, length, expiresAt);
      const allowedUids = await this.uidsFor(usernames);
      const codes: string[] = [];
      const batch = writeBatch(this.fs);
      for (let i = 0; i < count; i++) {
        const code = accessCode(length);
        codes.push(code);
        batch.set(doc(this.fs, 'accessCodes', code), { tier, expiresAt, allowedUids, createdBy: uid, createdAt: Date.now(), usedBy: null, usedAt: null, revoked: false });
      }
      await this.guard(() => batch.commit(), 'Only the developer account can make codes.');
      return codes;
    },

    listSurgeCodes: async (): Promise<AccessCode[]> => {
      this.requireAdmin();
      const snap = await this.guard(() => getDocs(query(collection(this.fs, 'accessCodes'), orderBy('createdAt', 'desc'), limit(200))));
      return snap.docs.map((d) => {
        const c = d.data();
        return {
          code: d.id,
          tier: c.tier === 'full' || c.tier === 'lila' ? c.tier : 'basic',
          expiresAt: num(c.expiresAt),
          allowedUids: Array.isArray(c.allowedUids) ? c.allowedUids : [],
          createdBy: text(c.createdBy),
          createdAt: num(c.createdAt),
          usedBy: c.usedBy ?? null,
          usedAt: c.usedAt == null ? null : num(c.usedAt),
          revoked: c.revoked === true,
        };
      });
    },

    revokeSurgeCode: async (code: string) => {
      this.requireAdmin();
      await this.guard(() => updateDoc(doc(this.fs, 'accessCodes', code), { revoked: true }));
    },

    createPrivateChat: async (name: string): Promise<Server> => {
      const uid = this.requireAdmin();
      const clean = name.trim();
      if (clean.length < 2 || clean.length > 100) throw new ApiError('Give the chat a name (2–100 characters).');
      const sref = doc(collection(this.fs, 'servers'));
      const server: Server = { id: sref.id, name: clean, iconUrl: null, ownerId: uid, memberIds: [uid], createdAt: Date.now(), private: true };
      const tref = doc(collection(sref, 'channels'));
      const vref = doc(collection(sref, 'channels'));
      const batch = writeBatch(this.fs);
      batch.set(sref, server);
      batch.set(tref, { id: tref.id, type: 'text', serverId: sref.id, name: 'chat', topic: 'Private chat', position: 0, recipientIds: [], lastMessageAt: 0 });
      batch.set(vref, { id: vref.id, type: 'voice', serverId: sref.id, name: 'Call', topic: '', position: 1, recipientIds: [], lastMessageAt: 0 });
      await this.guard(() => batch.commit(), 'Only the developer account can make private chats.');
      return server;
    },

    generateChatCodes: async (serverId, { expiresAt, count, length, usernames }) => {
      const uid = this.requireAdmin();
      const s = this.ownedServer(serverId);
      if (!s.private) throw new ApiError('That isn’t a private chat.');
      this.checkCodeInput(count, length, expiresAt);
      const allowedUids = await this.uidsFor(usernames);
      if (allowedUids.length === 0) throw new ApiError('Private chat codes only work for the people you list. Add at least one username.');
      const codes: string[] = [];
      const batch = writeBatch(this.fs);
      for (let i = 0; i < count; i++) {
        const code = accessCode(length).toLowerCase();
        codes.push(code);
        batch.set(doc(this.fs, 'invites', code), { serverId, createdBy: uid, createdAt: Date.now(), expiresAt, allowedUids });
      }
      await this.guard(() => batch.commit());
      return codes;
    },

    listChatCodes: async (serverId: ID): Promise<ChatInvite[]> => {
      const uid = this.requireAdmin();
      const snap = await this.guard(() => getDocs(query(collection(this.fs, 'invites'), where('createdBy', '==', uid), where('serverId', '==', serverId))));
      return snap.docs
        .map((d) => {
          const c = d.data();
          return {
            code: d.id,
            serverId,
            expiresAt: c.expiresAt == null ? null : num(c.expiresAt),
            allowedUids: Array.isArray(c.allowedUids) ? c.allowedUids : [],
            createdAt: num(c.createdAt),
          };
        })
        .sort((a, b) => b.createdAt - a.createdAt);
    },

    revokeChatCode: async (code: string) => {
      this.requireAdmin();
      await this.guard(() => deleteDoc(doc(this.fs, 'invites', code)));
    },
  };

  // ── premium ───────────────────────────────────────────

  async getPlans(): Promise<PremiumPlan[]> {
    return PLANS;
  }

  async subscribe(tier: Exclude<PremiumTier, 'none'>) {
    const uid = this.requireUid();
    const link = config.stripeLinks[tier];
    if (!link) {
      throw new ApiError(
        `Card payments aren't set up. Ask the app's developer for a ${PREMIUM_NAME} code and redeem it below.`,
      );
    }
    const url = new URL(link);
    url.searchParams.set('client_reference_id', uid);
    return { checkoutUrl: url.toString() };
  }

  async cancelSubscription() {
    throw new ApiError('To cancel, use the "Manage subscription" link in your Stripe receipt email, or ask the app owner.');
  }
}

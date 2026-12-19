import { config } from '../config';
import type {
  AccessCode,
  ChatInvite,
  Attachment,
  CallSignal,
  Channel,
  ChannelType,
  GatewayEvent,
  ID,
  Me,
  Message,
  PremiumPlan,
  PremiumTier,
  CodeTier,
  ProfilePatch,
  SearchInfo,
  Server,
  User,
  VoiceStateInput,
} from '../types';
import { FirebaseBackend } from './firebase/FirebaseBackend';
import { MockBackend } from './mock/MockBackend';
import { RemoteBackend } from './remote/RemoteBackend';
export { AuthError } from './errors';

export type UploadPurpose = 'avatar' | 'banner' | 'icon' | 'attachment';

/**
 * Everything the UI needs from a server. Two implementations ship:
 *  - MockBackend   – runs entirely in the browser so you can build/test the UI today.
 *  - RemoteBackend – REST + WebSocket client for your real server (see docs/API.md).
 */
export interface Backend {
  readonly kind: 'mock' | 'remote' | 'firebase';
  /** Set when the backend can't work yet (e.g. missing config); shown on the sign-in screen. */
  readonly setupProblem?: string | null;

  // ── Auth ──────────────────────────────────────────────
  /** True if a stored session exists (token / cookie). */
  restoreSession(): Promise<boolean>;
  /** Exchange a Google Identity Services ID token for a Pulse session. */
  signInWithGoogle(idToken: string): Promise<void>;
  /** Backends with their own Google popup (Firebase) implement this instead of the GIS button. */
  signInWithGooglePopup?(): Promise<void>;
  /** Local-emulator-only sign-in with a fake Google account. */
  signInWithEmulator?(name: string): Promise<void>;
  /** Email + password accounts (Firebase). */
  signInWithEmail?(email: string, password: string): Promise<void>;
  signUpWithEmail?(email: string, password: string): Promise<void>;
  sendPasswordReset?(email: string): Promise<void>;
  /** Sign in with your passkey (20 letters and numbers) instead of email + password (Firebase). */
  signInWithPasskey?(passkey: string): Promise<void>;
  /** Your passkey: see it, let it sign you in, or make a new one (Firebase). */
  readonly passkey?: PasskeyTools;
  /** Add a password to a Google-only account so it can also sign in with email + password. */
  setPassword?(password: string): Promise<void>;
  /** Turn a Surge code from the developer into premium. */
  /** Surge or Lila Bringhurst, whichever the code is for. */
  redeemCode?(code: string): Promise<{ tier: CodeTier }>;
  /** Developer panel (only works for admins). */
  readonly dev?: DevTools;
  /** Gemini with tools (function calling), for the PULSE bot. Firebase only. */
  readonly ai?: AiTools;
  /** Post a bot's reply in that bot's private chat with you (PULSE, Overview). */
  postBotMessage?(channelId: ID, content: string, extra?: { search?: SearchInfo }): Promise<void>;
  /** How far you've read each DM, kept between visits and devices (Firebase). */
  readonly readState?: ReadState;
  signOut(): Promise<void>;

  // ── Realtime ──────────────────────────────────────────
  /** Open the gateway. The first event delivered is READY. Returns a disconnect function. */
  connect(onEvent: (e: GatewayEvent) => void, onStatus?: (s: GatewayStatus) => void): () => void;

  // ── Users ─────────────────────────────────────────────
  updateMe(patch: ProfilePatch): Promise<Me>;
  checkUsername(username: string): Promise<{ available: boolean; reason?: string }>;
  getUser(id: ID): Promise<User>;
  uploadFile(file: File | Blob, purpose: UploadPurpose): Promise<Attachment>;

  // ── Servers ───────────────────────────────────────────
  createServer(input: { name: string; iconUrl?: string | null }): Promise<Server>;
  updateServer(id: ID, patch: { name?: string; iconUrl?: string | null }): Promise<Server>;
  deleteServer(id: ID): Promise<void>;
  leaveServer(id: ID): Promise<void>;
  createInvite(serverId: ID): Promise<string>;
  joinServer(code: string): Promise<Server>;
  listMembers(serverId: ID): Promise<User[]>;
  /** Owner only. `announceIn`: a text channel to post "X was kicked" in. */
  kickMember(serverId: ID, userId: ID, opts?: { announceIn?: ID }): Promise<void>;
  /** Owner only: remove someone and stop them rejoining, even with an invite. */
  banMember?(serverId: ID, userId: ID, opts?: { announceIn?: ID }): Promise<void>;
  unbanMember?(serverId: ID, userId: ID): Promise<void>;

  // ── Channels ──────────────────────────────────────────
  createChannel(serverId: ID, input: { name: string; type: Extract<ChannelType, 'text' | 'voice'>; topic?: string }): Promise<Channel>;
  updateChannel(id: ID, patch: { name?: string; topic?: string }): Promise<Channel>;
  deleteChannel(id: ID): Promise<void>;
  openDM(userId: ID): Promise<Channel>;

  // ── Messages ──────────────────────────────────────────
  getMessages(channelId: ID, opts?: { before?: ID; limit?: number }): Promise<Message[]>;
  sendMessage(channelId: ID, input: { content: string; replyToId?: ID | null; attachments?: Attachment[]; nonce: string }): Promise<Message>;
  editMessage(channelId: ID, messageId: ID, content: string): Promise<Message>;
  deleteMessage(channelId: ID, messageId: ID): Promise<void>;
  addReaction(channelId: ID, messageId: ID, emoji: string): Promise<void>;
  removeReaction(channelId: ID, messageId: ID, emoji: string): Promise<void>;
  sendTyping(channelId: ID): Promise<void>;

  // ── Friends ───────────────────────────────────────────
  sendFriendRequest(username: string): Promise<void>;
  acceptFriend(userId: ID): Promise<void>;
  removeRelationship(userId: ID): Promise<void>;
  blockUser(userId: ID): Promise<void>;

  // ── Voice / video ─────────────────────────────────────
  updateVoiceState(state: VoiceStateInput): void;
  sendSignal(signal: CallSignal): void;

  // ── Premium ───────────────────────────────────────────
  getPlans(): Promise<PremiumPlan[]>;
  /** Mock: upgrades instantly. Remote: returns a checkout URL (e.g. Stripe) to redirect to. */
  subscribe(tier: Exclude<PremiumTier, 'none'>): Promise<{ checkoutUrl?: string }>;
  cancelSubscription(): Promise<void>;
}

export type GatewayStatus = 'connecting' | 'connected' | 'reconnecting' | 'closed';

// ── Gemini (shapes match Firebase AI Logic's, so they pass straight through) ──
export type AiPart =
  | { text: string }
  | { functionCall: { name: string; args: object } }
  | { functionResponse: { name: string; response: object } };
export interface AiContent {
  role: 'user' | 'model';
  parts: AiPart[];
}
/** A tool the model may ask to use. `parameters` is a JSON-schema-style object. */
export interface AiFunction {
  name: string;
  description: string;
  parameters?: { type: 'object'; properties: Record<string, object>; required?: string[] };
}
export interface AiTools {
  /** One model turn. Throws an Error whose message is already friendly. */
  generate(req: { system: string; contents: AiContent[]; tools: AiFunction[] }): Promise<{
    content: AiContent;
    text: string;
    calls: { name: string; args: Record<string, unknown> }[];
  }>;
  /** Answer a question with Google Search (Overview's search_web). */
  search(query: string): Promise<{ text: string } & SearchInfo>;
}

export interface DevTools {
  /**
   * True if these digits are the secret developer code and this is the developer account.
   * The code is kept in Firebase; Firebase's rules do the comparing, never this website.
   */
  checkSecretCode(digits: string): Promise<boolean>;
  generateSurgeCodes(input: { tier: CodeTier; expiresAt: number; count: number; length: number; usernames: string[] }): Promise<string[]>;
  listSurgeCodes(): Promise<AccessCode[]>;
  revokeSurgeCode(code: string): Promise<void>;
  createPrivateChat(name: string): Promise<Server>;
  generateChatCodes(serverId: ID, input: { expiresAt: number | null; count: number; length: number; usernames: string[] }): Promise<string[]>;
  listChatCodes(serverId: ID): Promise<ChatInvite[]>;
  revokeChatCode(code: string): Promise<void>;
}

/** Mock-only helpers for signing in without Google. */
export interface DemoAuth {
  listDemoAccounts(): User[];
  continueAs(userId: ID): Promise<void>;
  createDemoAccount(input: { displayName: string; email?: string }): Promise<void>;
  resetDemoData(): void;
}

export { friendlyFirebaseError } from './firebase/FirebaseBackend';

export const backend: Backend =
  config.backend === 'firebase' ? new FirebaseBackend() : config.backend === 'remote' ? new RemoteBackend() : new MockBackend();

export function demoAuth(): DemoAuth | null {
  return backend instanceof MockBackend ? backend : null;
}

export interface ReadState {
  /** Messages from others in each DM that came in while you were away (up to 100 a chat). */
  unreadCounts(): Promise<Record<ID, number>>;
  /** You've seen this DM up to its newest message (sent at `newest`). */
  markRead(channelId: ID, newest: number): void;
}

export interface PasskeyTools {
  get(): Promise<{ passkey: string; canSignIn: boolean }>;
  /** Type your password once so the passkey can sign you in. */
  turnOn(password: string): Promise<void>;
  /** A brand new passkey; the old one stops working. */
  regenerate(): Promise<string>;
}

import { backend } from '../api/backend';
import { AuthError } from '../api/errors';
import { callManager } from '../calls/CallManager';
import { newId } from '../lib/id';
import { ringer } from '../lib/sounds';
import { CARL_CHANNEL_ID, CARL_USER_ID, isDevSecret } from '../lib/carl';
import { DEV_UNLOCK_KEY } from '../lib/devPassword';
import type { Attachment, ID, Message } from '../types';
import { applyEvent, get, persistUiPrefs, resetStore, set, sortedServerChannels, toast, type Modal } from './store';

let disconnect: (() => void) | null = null;

// ── session ───────────────────────────────────────────

export async function boot() {
  window.addEventListener('pulse:auth-expired', () => {
    if (get().auth !== 'signedOut') toast('Please sign in again.', 'error');
    void signOut();
  });
  window.addEventListener('pulse:connect-error', (e) => set({ connectError: (e as CustomEvent<string>).detail }));
  try {
    if (await backend.restoreSession()) startGateway();
    else set({ auth: 'signedOut' });
  } catch {
    set({ auth: 'signedOut' });
  }
}

export function startGateway() {
  disconnect?.();
  set({ auth: 'connecting', connectError: null });
  try {
    disconnect = backend.connect(
      (e) => {
        applyEvent(e);
        callManager.onEvent(e);
        if (e.t === 'READY') restoreRoute();
        if (e.t === 'CALL_RING' && !get().channels[e.d.channelId]) {
          backend.openDM(e.d.callerId).then((ch) => {
            const s = get();
            set({ channels: { ...s.channels, [ch.id]: { ...s.channels[ch.id], ...ch } } });
          }, () => {});
        }
      },
      (gateway) => set({ gateway }),
    );
  } catch (err) {
    handleError(err);
  }
}

export async function signOut() {
  callManager.leave();
  ringer.stop();
  disconnect?.();
  disconnect = null;
  await backend.signOut().catch(() => {});
  resetStore('signedOut');
}

export function handleError(err: unknown) {
  if (err instanceof AuthError) {
    disconnect?.();
    disconnect = null;
    resetStore('signedOut');
    toast(err.message, 'error');
    return;
  }
  console.error(err);
  toast(err instanceof Error ? err.message : String(err), 'error');
}

/** Run a backend call, turning failures into toasts. */
export async function run<T>(fn: () => Promise<T>, success?: string): Promise<T | undefined> {
  try {
    const out = await fn();
    if (success) toast(success, 'success');
    return out;
  } catch (err) {
    handleError(err);
    return undefined;
  }
}

// ── navigation ────────────────────────────────────────

function restoreRoute() {
  const { route, channels } = get();
  if (route.channelId && !channels[route.channelId]) set({ route: { serverId: route.serverId, channelId: null } });
  const r = get().route;
  if (r.serverId !== '@me' && !r.channelId) selectServer(r.serverId);
  if (r.channelId) void loadMessages(r.channelId);
}

export function markRead(channelId: ID | null) {
  if (!channelId) return;
  const { unread, mentions } = get();
  if (!unread[channelId] && !mentions[channelId]) return;
  const u = { ...unread };
  const m = { ...mentions };
  delete u[channelId];
  delete m[channelId];
  set({ unread: u, mentions: m });
}

export function goHome(channelId: ID | null = null) {
  set({ route: { serverId: '@me', channelId }, profileCard: null });
  markRead(channelId);
  if (channelId) void loadMessages(channelId);
}

export function selectServer(serverId: ID) {
  const s = get();
  const list = sortedServerChannels(s.channels, serverId);
  const last = s.lastChannelByServer[serverId];
  const target = last && s.channels[last]?.serverId === serverId && s.channels[last].type === 'text' ? last : (list.find((c) => c.type === 'text')?.id ?? null);
  set({ route: { serverId, channelId: target }, profileCard: null });
  markRead(target);
  if (target) void loadMessages(target);
}

export function selectChannel(channelId: ID) {
  const s = get();
  const ch = s.channels[channelId];
  if (!ch) return;
  if (ch.type === 'voice') {
    void callManager.join(ch.id);
    set({ route: { serverId: ch.serverId!, channelId } });
    return;
  }
  const serverId = ch.serverId ?? '@me';
  set({
    route: { serverId, channelId },
    lastChannelByServer: ch.serverId ? { ...s.lastChannelByServer, [ch.serverId]: channelId } : s.lastChannelByServer,
    profileCard: null,
  });
  persistUiPrefs();
  markRead(channelId);
  void loadMessages(channelId);
}

export function openModal(modal: Modal) {
  set({ modal, profileCard: null });
}

export function closeModal() {
  set({ modal: null });
}

export function confirmAction(opts: Omit<Extract<Modal, { kind: 'confirm' }>, 'kind'>) {
  openModal({ kind: 'confirm', ...opts });
}

// ── messages ──────────────────────────────────────────

const PAGE = 50;
const loading = new Set<ID>();

export async function loadMessages(channelId: ID) {
  if (get().messages[channelId] || loading.has(channelId)) return;
  loading.add(channelId);
  try {
    const list = await backend.getMessages(channelId, { limit: PAGE });
    const s = get();
    // Merge with anything that arrived over the gateway while we were fetching.
    const live = s.messages[channelId] ?? [];
    const ids = new Set(list.map((m) => m.id));
    set({
      messages: { ...s.messages, [channelId]: [...list, ...live.filter((m) => !ids.has(m.id))] },
      historyDone: { ...s.historyDone, [channelId]: list.length < PAGE },
    });
  } catch (err) {
    handleError(err);
  } finally {
    loading.delete(channelId);
  }
}

export async function loadOlder(channelId: ID): Promise<boolean> {
  const s = get();
  const list = s.messages[channelId];
  if (!list?.length || s.historyDone[channelId] || loading.has(channelId)) return false;
  loading.add(channelId);
  try {
    const older = await backend.getMessages(channelId, { before: list[0].id, limit: PAGE });
    const now = get();
    set({
      messages: { ...now.messages, [channelId]: [...older, ...(now.messages[channelId] ?? [])] },
      historyDone: { ...now.historyDone, [channelId]: older.length < PAGE },
    });
    return older.length > 0;
  } catch (err) {
    handleError(err);
    return false;
  } finally {
    loading.delete(channelId);
  }
}

// ── CARL BOT's secret developer unlock ────────────────

/** A message only this browser sees (not saved, never sent to Gemini). */
function localMessage(authorId: ID, content: string) {
  applyEvent({
    t: 'MESSAGE_CREATE',
    d: { id: `local-${newId()}`, channelId: CARL_CHANNEL_ID, authorId, content, kind: 'default', createdAt: Date.now(), editedAt: null, replyToId: null, attachments: [], reactions: [] },
  });
}

export function cancelCarlPasscode() {
  set({ carlAwaitingPasscode: false });
  localMessage(CARL_USER_ID, 'Okay, never mind. 👍');
}

export async function submitCarlPasscode(passcode: string) {
  const s = get();
  set({ carlAwaitingPasscode: false });
  localMessage(s.me?.id ?? '', '••••••••');
  const dev = backend.dev;
  if (!s.me?.admin || !dev) {
    localMessage(CARL_USER_ID, "That only works on the app developer's account.");
    return;
  }
  if (!(await dev.hasDevPassword())) {
    localMessage(CARL_USER_ID, 'No developer passcode is set yet. Set one in **Settings → Developer** first.');
    return;
  }
  if (await dev.checkDevPassword(passcode)) {
    try {
      sessionStorage.setItem(DEV_UNLOCK_KEY, s.me.id);
    } catch {
      /* private mode */
    }
    localMessage(CARL_USER_ID, '✅ **Developer mode unlocked.** Opening the developer panel…');
    setTimeout(() => openModal({ kind: 'settings', tab: 'developer' }), 900);
  } else {
    localMessage(CARL_USER_ID, "❌ That's not the developer passcode.");
  }
}

export async function sendMessage(channelId: ID, content: string, attachments: Attachment[] = []) {
  const s = get();
  if (!s.me) return;
  if (channelId === CARL_CHANNEL_ID && attachments.length === 0 && isDevSecret(content)) {
    localMessage(s.me.id, content.trim());
    localMessage(CARL_USER_ID, '🔐 Secret code accepted. Type the developer passcode below.');
    set({ carlAwaitingPasscode: true });
    return;
  }
  const nonce = newId();
  const replyToId = s.replyingTo[channelId] ?? null;
  const optimistic: Message & { pending: boolean } = {
    id: `pending-${nonce}`,
    nonce,
    channelId,
    authorId: s.me.id,
    content: content.trim(),
    kind: 'default',
    createdAt: Date.now(),
    editedAt: null,
    replyToId,
    attachments,
    reactions: [],
    pending: true,
  };
  set({
    messages: { ...s.messages, [channelId]: [...(s.messages[channelId] ?? []), optimistic] },
    replyingTo: { ...s.replyingTo, [channelId]: null },
  });
  lastTyping.delete(channelId);
  try {
    const msg = await backend.sendMessage(channelId, { content, attachments, replyToId, nonce });
    const now = get();
    const list = now.messages[channelId] ?? [];
    set({ messages: { ...now.messages, [channelId]: list.map((m) => (m.nonce === nonce || m.id === msg.id ? msg : m)).filter((m, i, arr) => arr.findIndex((x) => x.id === m.id) === i) } });
  } catch (err) {
    const now = get();
    set({ messages: { ...now.messages, [channelId]: (now.messages[channelId] ?? []).map((m) => (m.nonce === nonce ? { ...m, pending: false, failed: true } : m)) } });
    handleError(err);
  }
}

export function discardFailed(channelId: ID, nonce: string) {
  const s = get();
  set({ messages: { ...s.messages, [channelId]: (s.messages[channelId] ?? []).filter((m) => m.nonce !== nonce || !m.failed) } });
}

const lastTyping = new Map<ID, number>();
export function notifyTyping(channelId: ID) {
  const now = Date.now();
  if (now - (lastTyping.get(channelId) ?? 0) < 6000) return;
  lastTyping.set(channelId, now);
  backend.sendTyping(channelId).catch(() => {});
}

export function toggleReaction(channelId: ID, messageId: ID, emoji: string) {
  const s = get();
  const m = s.messages[channelId]?.find((x) => x.id === messageId);
  const mine = !!(s.me && m?.reactions.find((r) => r.emoji === emoji)?.userIds.includes(s.me.id));
  void run(() => (mine ? backend.removeReaction(channelId, messageId, emoji) : backend.addReaction(channelId, messageId, emoji)));
}

export function setReplyingTo(channelId: ID, messageId: ID | null) {
  set((s) => ({ replyingTo: { ...s.replyingTo, [channelId]: messageId } }));
}

// ── people ────────────────────────────────────────────

export async function openDM(userId: ID) {
  const ch = await run(() => backend.openDM(userId));
  if (!ch) return;
  const s = get();
  set({ channels: { ...s.channels, [ch.id]: { ...s.channels[ch.id], ...ch } } });
  goHome(ch.id);
}

export async function startCall(channelId: ID, video: boolean) {
  const s = get();
  if (s.route.channelId !== channelId) goHome(channelId);
  await callManager.join(channelId, { video });
}

export async function callUser(userId: ID, video: boolean) {
  const ch = await run(() => backend.openDM(userId));
  if (!ch) return;
  const s = get();
  set({ channels: { ...s.channels, [ch.id]: { ...s.channels[ch.id], ...ch } } });
  goHome(ch.id);
  await callManager.join(ch.id, { video });
}

export function showProfile(userId: ID, anchor: { x: number; y: number }, serverId?: ID) {
  set({ profileCard: { userId, x: anchor.x, y: anchor.y, serverId } });
}

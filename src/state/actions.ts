import { backend } from '../api/backend';
import { AuthError } from '../api/errors';
import { callManager } from '../calls/CallManager';
import { newId } from '../lib/id';
import { ringer } from '../lib/sounds';
import { CARL_CHANNEL_ID, CARL_USER_ID, devCodeDigits } from '../lib/carl';
import type { Attachment, ID, Message } from '../types';
import { runCommand } from './commands';
import { listenForNotificationClicks } from '../lib/notifications';
import { notifyForEvent, startTitleBadge } from './notify';
import { startReminders } from './reminders';
import { isAgentChannel, runAgent } from './pulse';
import { applyEvent, get, localMessage, persistUiPrefs, resetStore, set, sortedServerChannels, toast, useStore, type Modal } from './store';

let disconnect: (() => void) | null = null;

// ── session ───────────────────────────────────────────

export async function boot() {
  startTitleBadge();
  listenForNotificationClicks((id) => openChannelWhenReady(id));
  startReminders();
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
        const before = e.t === 'RELATIONSHIP_UPDATE' ? get().relationships[e.d.user.id] : undefined;
        applyEvent(e);
        notifyForEvent(e, before);
        callManager.onEvent(e);
        if (e.t === 'READY') {
          restoreRoute();
          void loadUnread();
        }
        // Came in while that chat is open in front of you: it's read (also after a restart).
        if (e.t === 'MESSAGE_CREATE' && e.d.channelId === get().route.channelId && document.visibilityState === 'visible') markRead(e.d.channelId);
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

/** DMs that got messages while you were away get their red numbers (and the app icon's) back. */
async function loadUnread() {
  const rs = backend.readState;
  if (!rs) return;
  // Recount every DM from scratch; messages arriving from now on add to it live.
  const s0 = get();
  const isDM = (id: ID) => s0.channels[id]?.serverId === null;
  const keep = (m: Record<ID, number>) => Object.fromEntries(Object.entries(m).filter(([id]) => !isDM(id)));
  set({ unread: keep(s0.unread), mentions: keep(s0.mentions) });
  const counts = await rs.unreadCounts().catch(() => ({}) as Record<ID, number>);
  const s = get();
  const unread = { ...s.unread };
  const mentions = { ...s.mentions };
  for (const [id, n] of Object.entries(counts)) {
    if (!s.channels[id]) continue;
    if (s.route.channelId === id && document.visibilityState === 'visible') continue; // it's open in front of you
    unread[id] = (unread[id] ?? 0) + n;
    mentions[id] = (mentions[id] ?? 0) + n;
  }
  set({ unread, mentions });
  if (s.route.channelId && document.visibilityState === 'visible') markRead(s.route.channelId);
}

export function markRead(channelId: ID | null) {
  if (!channelId) return;
  const { unread, mentions, channels } = get();
  const ch = channels[channelId];
  if (ch?.serverId === null) backend.readState?.markRead(channelId, ch.lastMessageAt);
  if (!unread[channelId] && !mentions[channelId]) return;
  const u = { ...unread };
  const m = { ...mentions };
  delete u[channelId];
  delete m[channelId];
  set({ unread: u, mentions: m });
}

export function goHome(channelId: ID | null = null) {
  set({ route: { serverId: '@me', channelId }, profileCard: null, view: 'chat', pane: 'main' });
  markRead(channelId);
  if (channelId) void loadMessages(channelId);
}

export function selectServer(serverId: ID) {
  const s = get();
  const list = sortedServerChannels(s.channels, serverId);
  const last = s.lastChannelByServer[serverId];
  const target = last && s.channels[last]?.serverId === serverId && s.channels[last].type === 'text' ? last : (list.find((c) => c.type === 'text')?.id ?? null);
  set({ route: { serverId, channelId: target }, profileCard: null, view: 'chat', pane: 'main' });
  markRead(target);
  if (target) void loadMessages(target);
}

export function selectChannel(channelId: ID) {
  const s = get();
  const ch = s.channels[channelId];
  if (!ch) return;
  if (ch.type === 'voice') {
    void callManager.join(ch.id);
    set({ route: { serverId: ch.serverId!, channelId }, view: 'chat', pane: 'main' });
    return;
  }
  const serverId = ch.serverId ?? '@me';
  set({
    route: { serverId, channelId },
    view: 'chat',
    pane: 'main',
    lastChannelByServer: ch.serverId ? { ...s.lastChannelByServer, [ch.serverId]: channelId } : s.lastChannelByServer,
    profileCard: null,
  });
  persistUiPrefs();
  markRead(channelId);
  void loadMessages(channelId);
}

/** The Discover page (get the app, bots, joining servers). */
export function openDiscover() {
  set({ view: 'discover', pane: 'main', profileCard: null });
}

/** Phones: back from a chat to the list of chats and channels. */
export function showList() {
  set({ pane: 'list' });
}

/**
 * Open a chat by id once it has loaded ("discover" opens Discover). Used by ?open= links (the
 * installed app's shortcuts) and by notifications clicked after Pulse was closed.
 */
export function openChannelWhenReady(id: string) {
  const go = () => {
    if (id === 'discover') {
      openDiscover();
      return true;
    }
    const ch = get().channels[id];
    if (!ch) return false;
    selectChannel(id);
    return true;
  };
  if (go()) return;
  const stop = useStore.subscribe(() => {
    if (go()) stop();
  });
  setTimeout(stop, 30_000);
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


/**
 * The developer sent CARL BOT something shaped like the secret code. Firebase compares it with
 * the code it keeps (the website never knows it). Returns true if it was the code.
 */
async function tryDevCode(content: string): Promise<boolean> {
  const s = get();
  const digits = devCodeDigits(content);
  if (!digits || !s.me?.admin || !backend.dev) return false;
  let ok = false;
  try {
    ok = await backend.dev.checkSecretCode(digits);
  } catch (err) {
    console.warn('[dev code]', err);
  }
  if (!ok) return false;
  localMessage(CARL_CHANNEL_ID, s.me.id, '•'.repeat(digits.length));
  localMessage(CARL_CHANNEL_ID, CARL_USER_ID, '**Developer mode unlocked.** Opening the developer panel…');
  setTimeout(() => openModal({ kind: 'settings', tab: 'developer' }), 900);
  return true;
}

export async function sendMessage(channelId: ID, content: string, attachments: Attachment[] = []) {
  const s = get();
  if (!s.me) return;
  if (attachments.length === 0 && content.trim().startsWith('/') && (await runCommand(channelId, content))) return;
  if (channelId === CARL_CHANNEL_ID && attachments.length === 0 && (await tryDevCode(content))) return;
  if (isAgentChannel(channelId) && s.botBusy) {
    toast(`${s.botBusy === channelId ? 'It' : 'Another bot'} is still working on your last request.`);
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
    if (isAgentChannel(channelId)) void runAgent(channelId);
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

/** Polls and events: one choice each, so picking another option moves your vote. Picking yours again takes it back. */
export function vote(channelId: ID, messageId: ID, emoji: string, choices: string[]) {
  const s = get();
  const me = s.me?.id;
  const m = s.messages[channelId]?.find((x) => x.id === messageId);
  if (!me || !m) return;
  const mine = m.reactions.filter((r) => choices.includes(r.emoji) && r.userIds.includes(me)).map((r) => r.emoji);
  void run(async () => {
    for (const e of mine) await backend.removeReaction(channelId, messageId, e);
    if (!mine.includes(emoji)) await backend.addReaction(channelId, messageId, emoji);
  });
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

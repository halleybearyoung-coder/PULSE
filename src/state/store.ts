import { create } from 'zustand';
import type { GatewayStatus } from '../api/backend';
import type { Channel, ChannelType, GatewayEvent, ID, Me, Message, Relationship, Server, User, VoiceState } from '../types';

export type SettingsTab = 'account' | 'profile' | 'premium' | 'lila' | 'voice' | 'notifications' | 'demo' | 'developer';

export type Modal =
  | { kind: 'addServer' }
  | { kind: 'createChannel'; serverId: ID; type: Extract<ChannelType, 'text' | 'voice'> }
  | { kind: 'editChannel'; channelId: ID }
  | { kind: 'serverSettings'; serverId: ID }
  | { kind: 'invite'; serverId: ID }
  | { kind: 'settings'; tab?: SettingsTab }
  | { kind: 'newDM' }
  | { kind: 'image'; url: string; name?: string }
  | { kind: 'confirm'; title: string; body: string; confirmLabel: string; danger?: boolean; onConfirm: () => void | Promise<void> };

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error' | 'success';
}

export interface Route {
  /** '@me' = home (friends + DMs) */
  serverId: ID | '@me';
  /** null on @me = Friends page */
  channelId: ID | null;
}

export interface PendingMessage extends Message {
  pending?: boolean;
  failed?: boolean;
}

export interface State {
  auth: 'loading' | 'signedOut' | 'connecting' | 'ready';
  gateway: GatewayStatus;
  /** Why connecting failed (shown on the splash screen with Retry / Sign out). */
  connectError: string | null;
  me: Me | null;
  users: Record<ID, User>;
  servers: Record<ID, Server>;
  channels: Record<ID, Channel>;
  messages: Record<ID, PendingMessage[]>;
  /** true once we've loaded the oldest message of a channel */
  historyDone: Record<ID, boolean>;
  relationships: Record<ID, Relationship>;
  voice: Record<ID, VoiceState>;
  /** channelId → userId → expiry timestamp */
  typing: Record<ID, Record<ID, number>>;
  unread: Record<ID, number>;
  mentions: Record<ID, number>;

  route: Route;
  /** 'discover' shows the Discover page instead of the current chat. */
  view: 'chat' | 'discover';
  /** Phones show one thing at a time: the list of chats and channels, or the open one. */
  pane: 'list' | 'main';
  lastChannelByServer: Record<ID, ID>;
  modal: Modal | null;
  profileCard: { userId: ID; x: number; y: number; serverId?: ID } | null;
  toasts: Toast[];
  incomingCall: { channelId: ID; callerId: ID } | null;
  showMembers: boolean;
  replyingTo: Record<ID, ID | null>;
  /** A bot (PULSE or Overview) is waiting for you to approve or deny this step. */
  botApproval: BotApproval | null;
  /** The chat of the bot that's working on a request (one at a time). */
  botBusy: ID | null;
  /** /gif asked the message box of this chat to open the GIF picker. */
  gifSearch: { channelId: ID; q: string } | null;
}

export interface BotApproval {
  channelId: ID;
  botName: string;
  title: string;
  details: string[];
}

const initial: State = {
  auth: 'loading',
  gateway: 'connecting',
  connectError: null,
  me: null,
  users: {},
  servers: {},
  channels: {},
  messages: {},
  historyDone: {},
  relationships: {},
  voice: {},
  typing: {},
  unread: {},
  mentions: {},
  route: { serverId: '@me', channelId: null },
  view: 'chat',
  pane: 'list',
  lastChannelByServer: JSON.parse(localStorage.getItem('pulse.lastChannels') ?? '{}'),
  modal: null,
  profileCard: null,
  toasts: [],
  incomingCall: null,
  showMembers: localStorage.getItem('pulse.showMembers') !== '0',
  replyingTo: {},
  botApproval: null,
  botBusy: null,
  gifSearch: null,
};

export const useStore = create<State>(() => initial);
export const get = useStore.getState;
export const set = useStore.setState;

export function resetStore(auth: State['auth']) {
  set({ ...initial, auth, lastChannelByServer: get().lastChannelByServer, showMembers: get().showMembers });
}

const byId = <T extends { id: ID }>(list: T[]) => Object.fromEntries(list.map((x) => [x.id, x])) as Record<ID, T>;

let toastSeq = 0;
export function toast(text: string, tone: Toast['tone'] = 'info') {
  const id = ++toastSeq;
  set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), tone === 'error' ? 6000 : 3500);
}

export function mentionsMe(content: string, me: Me | null): boolean {
  if (!me) return false;
  return new RegExp(`@(${me.username.replace(/\./g, '\\.')}|everyone|here)\\b`, 'i').test(content);
}

function upsertMessage(list: PendingMessage[] | undefined, m: Message): PendingMessage[] | undefined {
  if (!list) return undefined; // channel not loaded yet; history fetch will include it
  const i = list.findIndex((x) => x.id === m.id || (m.nonce && x.nonce === m.nonce));
  if (i === -1) return [...list, m];
  const next = list.slice();
  next[i] = m;
  return next;
}

function removeServerLocal(s: State, serverId: ID): Partial<State> {
  const servers = { ...s.servers };
  delete servers[serverId];
  const channels = Object.fromEntries(Object.entries(s.channels).filter(([, c]) => c.serverId !== serverId));
  const route = s.route.serverId === serverId ? { serverId: '@me' as const, channelId: null } : s.route;
  return { servers, channels, route };
}

/** Apply a realtime event to the store. Every handler is idempotent. */
/** A message only this browser sees: not saved anywhere, never sent to Gemini. */
export function localMessage(channelId: ID, authorId: ID, content: string) {
  applyEvent({
    t: 'MESSAGE_CREATE',
    d: { id: `local-${crypto.randomUUID()}`, channelId, authorId, content, kind: 'default', createdAt: Date.now(), editedAt: null, replyToId: null, attachments: [], reactions: [] },
  });
}

export function applyEvent(e: GatewayEvent) {
  const s = get();
  switch (e.t) {
    case 'READY': {
      const { me, users, servers, channels, relationships, voiceStates } = e.d;
      const route = s.route.serverId !== '@me' && !servers.some((x) => x.id === s.route.serverId) ? { serverId: '@me' as const, channelId: null } : s.route;
      set({
        auth: 'ready',
        me,
        users: { ...byId(users), [me.id]: me },
        servers: byId(servers),
        channels: byId(channels),
        relationships: Object.fromEntries(relationships.map((r) => [r.userId, r])),
        voice: Object.fromEntries(voiceStates.map((v) => [v.userId, v])),
        messages: {},
        historyDone: {},
        route,
      });
      return;
    }
    case 'ME_UPDATE':
      set({ me: e.d, users: { ...s.users, [e.d.id]: e.d } });
      return;
    case 'USER_UPDATE': {
      const users = { ...s.users, [e.d.id]: { ...s.users[e.d.id], ...e.d } };
      if (s.me && e.d.id === s.me.id) set({ users, me: { ...s.me, ...e.d } });
      else set({ users });
      return;
    }
    case 'SERVER_CREATE': {
      const { server, channels, users } = e.d;
      set({
        servers: { ...s.servers, [server.id]: server },
        channels: { ...s.channels, ...byId(channels) },
        users: { ...byId(users), ...s.users, ...(s.me ? { [s.me.id]: s.me } : {}) },
      });
      return;
    }
    case 'SERVER_UPDATE':
      if (s.servers[e.d.id]) set({ servers: { ...s.servers, [e.d.id]: e.d } });
      return;
    case 'SERVER_DELETE':
      if (s.servers[e.d.id]) set(removeServerLocal(s, e.d.id));
      return;
    case 'SERVER_MEMBER_ADD': {
      const server = s.servers[e.d.serverId];
      if (!server) return;
      const memberIds = server.memberIds.includes(e.d.user.id) ? server.memberIds : [...server.memberIds, e.d.user.id];
      set({ servers: { ...s.servers, [server.id]: { ...server, memberIds } }, users: { ...s.users, [e.d.user.id]: e.d.user } });
      return;
    }
    case 'SERVER_MEMBER_REMOVE': {
      const server = s.servers[e.d.serverId];
      if (!server) return;
      if (s.me && e.d.userId === s.me.id) {
        set(removeServerLocal(s, server.id));
        return;
      }
      set({ servers: { ...s.servers, [server.id]: { ...server, memberIds: server.memberIds.filter((m) => m !== e.d.userId) } } });
      return;
    }
    case 'CHANNEL_CREATE': {
      const { channel, users } = e.d;
      if (channel.serverId && !s.servers[channel.serverId]) return;
      set({
        channels: { ...s.channels, [channel.id]: { ...s.channels[channel.id], ...channel } },
        users: users ? { ...byId(users), ...s.users } : s.users,
      });
      return;
    }
    case 'CHANNEL_UPDATE':
      if (s.channels[e.d.id]) set({ channels: { ...s.channels, [e.d.id]: e.d } });
      return;
    case 'CHANNEL_DELETE': {
      if (!s.channels[e.d.id]) return;
      const channels = { ...s.channels };
      delete channels[e.d.id];
      const route = s.route.channelId === e.d.id ? { serverId: s.route.serverId, channelId: null } : s.route;
      set({ channels, route });
      return;
    }
    case 'MESSAGE_CREATE': {
      const m = e.d;
      const ch = s.channels[m.channelId];
      if (!ch) return;
      const typing = s.typing[m.channelId];
      const patch: Partial<State> = {
        messages: { ...s.messages, [m.channelId]: upsertMessage(s.messages[m.channelId], m)! },
        channels: { ...s.channels, [ch.id]: { ...ch, lastMessageAt: Math.max(ch.lastMessageAt, m.createdAt) } },
      };
      if (!s.messages[m.channelId]) delete patch.messages![m.channelId];
      if (typing?.[m.authorId]) {
        const t = { ...typing };
        delete t[m.authorId];
        patch.typing = { ...s.typing, [m.channelId]: t };
      }
      const viewing = s.route.channelId === m.channelId && document.visibilityState === 'visible';
      if (s.me && m.authorId !== s.me.id && !viewing && m.kind !== 'system') {
        patch.unread = { ...s.unread, [m.channelId]: (s.unread[m.channelId] ?? 0) + 1 };
        if (ch.serverId === null || mentionsMe(m.content, s.me)) patch.mentions = { ...s.mentions, [m.channelId]: (s.mentions[m.channelId] ?? 0) + 1 };
      }
      set(patch);
      return;
    }
    case 'READ_STATE': {
      // Read on another device. Anything newer than that is still unread here.
      const id = e.d.channelId;
      const ch = s.channels[id];
      if (!ch || e.d.at < ch.lastMessageAt || (!s.unread[id] && !s.mentions[id])) return;
      const unread = { ...s.unread };
      const mentions = { ...s.mentions };
      delete unread[id];
      delete mentions[id];
      set({ unread, mentions });
      return;
    }
    case 'MESSAGE_UPDATE': {
      const list = s.messages[e.d.channelId];
      if (list) set({ messages: { ...s.messages, [e.d.channelId]: upsertMessage(list, e.d)! } });
      return;
    }
    case 'MESSAGE_DELETE': {
      const list = s.messages[e.d.channelId];
      if (list) set({ messages: { ...s.messages, [e.d.channelId]: list.filter((m) => m.id !== e.d.id) } });
      return;
    }
    case 'TYPING_START': {
      if (e.d.userId === s.me?.id) return;
      set({ typing: { ...s.typing, [e.d.channelId]: { ...s.typing[e.d.channelId], [e.d.userId]: Date.now() + 8000 } } });
      return;
    }
    case 'RELATIONSHIP_UPDATE':
      set({
        relationships: { ...s.relationships, [e.d.user.id]: e.d.relationship },
        users: { ...s.users, [e.d.user.id]: e.d.user },
      });
      return;
    case 'RELATIONSHIP_REMOVE': {
      const relationships = { ...s.relationships };
      delete relationships[e.d.userId];
      set({ relationships });
      return;
    }
    case 'VOICE_STATE_UPDATE': {
      const voice = { ...s.voice };
      if (e.d.state) voice[e.d.userId] = e.d.state;
      else delete voice[e.d.userId];
      const patch: Partial<State> = { voice };
      // Caller hung up before we answered
      const ic = s.incomingCall;
      if (ic && ic.callerId === e.d.userId && e.d.state?.channelId !== ic.channelId) patch.incomingCall = null;
      set(patch);
      return;
    }
    case 'CALL_RING':
      if (s.voice[s.me?.id ?? '']?.channelId === e.d.channelId) return;
      set({ incomingCall: e.d });
      return;
    case 'CALL_SIGNAL':
      return; // handled by the call manager
  }
}

// ── selectors ─────────────────────────────────────────

export function dmPartner(ch: Channel, meId: ID | undefined): ID | undefined {
  return ch.recipientIds.find((r) => r !== meId) ?? ch.recipientIds[0];
}

export function channelLabel(ch: Channel, users: Record<ID, User>, meId?: ID): string {
  if (ch.type === 'dm') return users[dmPartner(ch, meId) ?? '']?.displayName ?? 'Unknown user';
  if (ch.type === 'group')
    return (
      ch.name ||
      ch.recipientIds
        .filter((r) => r !== meId)
        .map((r) => users[r]?.displayName ?? '?')
        .join(', ')
    );
  return ch.name;
}

export function sortedServerChannels(channels: Record<ID, Channel>, serverId: ID): Channel[] {
  return Object.values(channels)
    .filter((c) => c.serverId === serverId)
    .sort((a, b) => a.position - b.position);
}

export function persistUiPrefs() {
  const s = get();
  localStorage.setItem('pulse.lastChannels', JSON.stringify(s.lastChannelByServer));
  localStorage.setItem('pulse.showMembers', s.showMembers ? '1' : '0');
}

export type { PendingMessage as UIMessage };

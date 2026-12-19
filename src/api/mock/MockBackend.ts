/**
 * An in-browser stand-in for the real server.
 *
 * - Data lives in localStorage, so every tab of this browser shares one "database".
 * - Each tab keeps its own signed-in user in sessionStorage, so two tabs can be two people.
 * - Realtime events (and WebRTC signalling) are relayed between tabs with BroadcastChannel,
 *   which means messages, typing, presence and even voice/video calls work across tabs.
 *
 * It mirrors the rules your server should enforce (permissions, username rules, premium
 * limits) so the UI behaves the same once you switch VITE_BACKEND to "remote".
 */
import type { Backend, DemoAuth, GatewayStatus, UploadPurpose } from '../backend';
import { ApiError, AuthError } from '../errors';
import { newId, inviteCode, colorFor } from '../../lib/id';
import { inlineUpload } from '../../lib/uploads';
import { parseInviteCode } from '../../lib/invite';
import { PLANS, PREMIUM_NAME, limitsFor, validateUsername } from '../../lib/premium';
import type {
  Attachment,
  CallSignal,
  Channel,
  GatewayEvent,
  ID,
  Me,
  Message,
  PremiumPlan,
  PremiumTier,
  Presence,
  ProfilePatch,
  Relationship,
  Server,
  User,
  VoiceState,
  VoiceStateInput,
} from '../../types';
import { createSeed, SEED, type MockDB, type UserRecord } from './seed';

const DB_KEY = 'pulse.mock.db.v1';
const SESSION_KEY = 'pulse.mock.session';
const BC_NAME = 'pulse.mock.gateway';
const ONLINE_TTL = 60_000;

type Audience = ID[] | '*';
interface Envelope {
  event: GatewayEvent;
  to: Audience;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function presenceOf(db: MockDB, u: UserRecord): Presence {
  const status = u.status === 'invisible' ? 'offline' : u.status;
  if (u.demo || u.bot) return status;
  const seen = db.online[u.id];
  return seen && Date.now() - seen < ONLINE_TTL ? status : 'offline';
}

function publicUser(db: MockDB, u: UserRecord): User {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    avatarUrl: u.avatarUrl,
    bannerUrl: u.bannerUrl,
    accentColor: u.accentColor,
    themeColors: u.themeColors,
    bio: u.bio,
    pronouns: u.pronouns,
    presence: presenceOf(db, u),
    customStatus: u.customStatus,
    premium: u.premium,
    premiumSince: u.premiumSince,
    badges: u.badges,
    bot: u.bot,
    createdAt: u.createdAt,
  };
}

function meOf(db: MockDB, u: UserRecord): Me {
  return { ...publicUser(db, u), email: u.email, status: u.status, onboarded: u.onboarded };
}

function decodeJwt(token: string): Record<string, string> {
  const part = token.split('.')[1];
  if (!part) throw new ApiError('Invalid Google credential');
  const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
  return JSON.parse(decodeURIComponent(escape(json)));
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

const DEMO_LINES = [
  'lol',
  "that's so real",
  'wait say more',
  '100%',
  "ok that's actually sick",
  'brb grabbing snacks 🍿',
  '🔥🔥🔥',
  'no because why is this so accurate',
  'love that for you',
];

export class MockBackend implements Backend, DemoAuth {
  readonly kind = 'mock' as const;
  private uid: ID | null = sessionStorage.getItem(SESSION_KEY);
  private bc = new BroadcastChannel(BC_NAME);
  private onEvent: ((e: GatewayEvent) => void) | null = null;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  /** What we last saw in storage, to catch broadcasts lost when another tab closed. */
  private knownVoice = new Set<ID>();
  private knownOnline = new Set<ID>();

  constructor() {
    this.bc.onmessage = (ev: MessageEvent<Envelope>) => this.deliver(ev.data);
    window.addEventListener('pagehide', () => this.markOffline());
    window.addEventListener('storage', (e) => e.key === DB_KEY && this.reconcile());
  }

  /**
   * A tab that closes writes "offline / left the call" to storage, but its BroadcastChannel
   * message can be dropped during unload. Storage events still arrive, so diff and repair.
   */
  private reconcile() {
    if (!this.onEvent || !this.uid) return;
    const db = this.read();
    for (const id of this.knownVoice) {
      if (!db.voice[id]) this.deliver({ event: { t: 'VOICE_STATE_UPDATE', d: { userId: id, state: null } }, to: '*' });
    }
    for (const id of this.knownOnline) {
      if (!db.online[id] && db.users[id]) this.deliver({ event: { t: 'USER_UPDATE', d: publicUser(db, db.users[id]) }, to: '*' });
    }
    this.snapshot(db);
  }

  private snapshot(db: MockDB) {
    this.knownVoice = new Set(Object.keys(db.voice));
    this.knownOnline = new Set(Object.keys(db.online));
  }

  // ── storage ───────────────────────────────────────────

  private read(): MockDB {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      try {
        return JSON.parse(raw) as MockDB;
      } catch {
        /* fall through and reseed */
      }
    }
    const db = createSeed();
    this.write(db);
    return db;
  }

  private write(db: MockDB) {
    try {
      localStorage.setItem(DB_KEY, JSON.stringify(db));
    } catch {
      throw new ApiError('The demo database is full (browser storage limit). Delete some images or reset demo data in Settings.');
    }
  }

  /** Read-modify-write. Throwing inside `fn` discards the changes. */
  private tx<T>(fn: (db: MockDB) => T): T {
    const db = this.read();
    const out = fn(db);
    this.write(db);
    return out;
  }

  // ── realtime plumbing ─────────────────────────────────

  private emit(event: GatewayEvent, to: Audience) {
    const env: Envelope = { event, to };
    this.deliver(env);
    this.bc.postMessage(env);
  }

  private deliver(env: Envelope) {
    const uid = this.uid;
    if (!this.onEvent || !uid) return;
    if (env.to !== '*' && !env.to.includes(uid)) return;
    queueMicrotask(() => this.onEvent?.(env.event));
  }

  private requireUid(): ID {
    if (!this.uid) throw new AuthError();
    return this.uid;
  }

  private audience(db: MockDB, ch: Channel): ID[] {
    return ch.serverId ? (db.servers[ch.serverId]?.memberIds ?? []) : ch.recipientIds;
  }

  private channelFor(db: MockDB, uid: ID, channelId: ID): Channel {
    const ch = db.channels[channelId];
    if (!ch || !this.audience(db, ch).includes(uid)) throw new ApiError('Unknown channel', 404);
    return ch;
  }

  private ownedServer(db: MockDB, uid: ID, serverId: ID): Server {
    const s = db.servers[serverId];
    if (!s) throw new ApiError('Unknown server', 404);
    if (s.ownerId !== uid) throw new ApiError('Only the server owner can do that', 403);
    return s;
  }

  private rel(db: MockDB, a: ID, b: ID): Relationship | undefined {
    return db.relationships[a]?.[b];
  }

  private setRel(db: MockDB, a: ID, b: ID, type: Relationship['type'] | null) {
    db.relationships[a] ??= {};
    if (type) db.relationships[a][b] = { userId: b, type, since: Date.now() };
    else delete db.relationships[a][b];
  }

  // ── auth ──────────────────────────────────────────────

  async restoreSession() {
    if (!this.uid) return false;
    if (!this.read().users[this.uid]) {
      this.setSession(null);
      return false;
    }
    return true;
  }

  private setSession(id: ID | null) {
    this.uid = id;
    if (id) sessionStorage.setItem(SESSION_KEY, id);
    else sessionStorage.removeItem(SESSION_KEY);
  }

  async signInWithGoogle(idToken: string) {
    // ⚠️ The mock trusts the token without checking its signature. Your server MUST verify
    // it with Google (audience = your client id) before trusting any field in it.
    const claims = decodeJwt(idToken);
    const existing = Object.values(this.read().users).find((u) => u.googleSub === claims.sub);
    const id =
      existing?.id ??
      this.createAccount({ displayName: claims.name || claims.email.split('@')[0], email: claims.email, avatarUrl: claims.picture ?? null, googleSub: claims.sub });
    this.setSession(id);
  }

  async signOut() {
    this.markOffline();
    clearInterval(this.heartbeat);
    this.onEvent = null;
    this.setSession(null);
  }

  private markOffline() {
    const uid = this.uid;
    if (!uid) return;
    try {
      const [pub, hadVoice] = this.tx((db) => {
        delete db.online[uid];
        const hadVoice = !!db.voice[uid];
        delete db.voice[uid];
        return [db.users[uid] ? publicUser(db, db.users[uid]) : null, hadVoice] as const;
      });
      if (hadVoice) this.emit({ t: 'VOICE_STATE_UPDATE', d: { userId: uid, state: null } }, '*');
      if (pub) this.emit({ t: 'USER_UPDATE', d: pub }, '*');
    } catch {
      /* best effort */
    }
  }

  // DemoAuth
  listDemoAccounts(): User[] {
    const db = this.read();
    return Object.values(db.users)
      .filter((u) => !u.demo && !u.bot)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((u) => publicUser(db, u));
  }

  async continueAs(userId: ID) {
    if (!this.read().users[userId]) throw new ApiError('That account no longer exists');
    this.setSession(userId);
  }

  async createDemoAccount(input: { displayName: string; email?: string }) {
    const name = input.displayName.trim();
    if (!name) throw new ApiError('Enter a display name');
    const id = this.createAccount({ displayName: name.slice(0, 32), email: input.email?.trim() || `${name.toLowerCase().replace(/\W+/g, '')}@example.com`, avatarUrl: null });
    this.setSession(id);
  }

  resetDemoData() {
    localStorage.removeItem(DB_KEY);
    this.setSession(null);
  }

  private uniqueUsername(db: MockDB, base: string): string {
    let clean = base.toLowerCase().replace(/[^a-z0-9_.]/g, '').replace(/\.{2,}/g, '.').slice(0, 24);
    if (clean.length < 2) clean = 'user';
    const taken = new Set(Object.values(db.users).map((u) => u.username));
    if (!taken.has(clean)) return clean;
    for (let i = 0; i < 1000; i++) {
      const candidate = `${clean}${Math.floor(Math.random() * 9000 + 1000)}`;
      if (!taken.has(candidate)) return candidate;
    }
    return `${clean}${Date.now()}`;
  }

  /** New accounts land in Pulse HQ with a couple of friends and a welcome DM. */
  private createAccount(input: { displayName: string; email: string; avatarUrl: string | null; googleSub?: string }): ID {
    const id = newId();
    const now = Date.now();
    const events: [GatewayEvent, Audience][] = [];
    this.tx((db) => {
      const rec: UserRecord = {
        id,
        username: this.uniqueUsername(db, input.email.split('@')[0] || input.displayName),
        displayName: input.displayName,
        avatarUrl: input.avatarUrl,
        bannerUrl: null,
        accentColor: colorFor(id),
        themeColors: null,
        bio: '',
        pronouns: '',
        presence: 'online',
        customStatus: '',
        premium: 'none',
        premiumSince: null,
        badges: Object.keys(db.users).length < 50 ? ['early'] : [],
        bot: false,
        createdAt: now,
        email: input.email,
        status: 'online',
        onboarded: false,
        googleSub: input.googleSub,
      };
      db.users[id] = rec;
      const pub = publicUser(db, rec);

      const hq = db.servers[SEED.hq];
      if (hq) {
        events.push([{ t: 'SERVER_MEMBER_ADD', d: { serverId: hq.id, user: pub } }, [...hq.memberIds]]);
        hq.memberIds.push(id);
        const general = db.channels[SEED.hqGeneral];
        if (general) {
          const m = this.makeMessage(general.id, id, '', 'system');
          (db.messages[general.id] ??= []).push(m);
          general.lastMessageAt = m.createdAt;
          events.push([{ t: 'MESSAGE_CREATE', d: m }, hq.memberIds]);
        }
      }
      for (const f of SEED.friends) {
        if (!db.users[f]) continue;
        this.setRel(db, id, f, 'friend');
        this.setRel(db, f, id, 'friend');
      }
      if (db.users[SEED.incomingFrom]) {
        this.setRel(db, id, SEED.incomingFrom, 'incoming');
        this.setRel(db, SEED.incomingFrom, id, 'outgoing');
      }
      if (db.users[SEED.bot]) {
        const dm: Channel = { id: newId(), type: 'dm', serverId: null, name: '', topic: '', position: 0, recipientIds: [id, SEED.bot], lastMessageAt: now };
        db.channels[dm.id] = dm;
        db.messages[dm.id] = [
          this.makeMessage(
            dm.id,
            SEED.bot,
            `Hey ${input.displayName}, welcome to **Pulse** 👋\n\nI'm the house bot. Message me anything, or say hi to Nova and Kai — they're already on your friends list. Juniper sent you a friend request too.`,
          ),
        ];
      }
    });
    for (const [e, to] of events) this.emit(e, to);
    return id;
  }

  // ── gateway ───────────────────────────────────────────

  connect(onEvent: (e: GatewayEvent) => void, onStatus?: (s: GatewayStatus) => void) {
    const uid = this.requireUid();
    this.onEvent = onEvent;
    onStatus?.('connecting');
    const beat = () => this.tx((db) => void (db.online[uid] = Date.now()));
    beat();
    clearInterval(this.heartbeat);
    this.heartbeat = setInterval(beat, 20_000);

    let cancelled = false;
    setTimeout(() => {
      if (cancelled || this.uid !== uid) return;
      const db = this.read();
      const rec = db.users[uid];
      if (!rec) return;
      this.snapshot(db);
      onEvent({ t: 'READY', d: this.buildReady(db, uid) });
      onStatus?.('connected');
      this.emit({ t: 'USER_UPDATE', d: publicUser(db, rec) }, '*');
    }, 300);

    return () => {
      cancelled = true;
      clearInterval(this.heartbeat);
      if (this.onEvent === onEvent) this.onEvent = null;
    };
  }

  private buildReady(db: MockDB, uid: ID) {
    const servers = Object.values(db.servers).filter((s) => s.memberIds.includes(uid));
    const serverIds = new Set(servers.map((s) => s.id));
    const channels = Object.values(db.channels).filter((c) => (c.serverId ? serverIds.has(c.serverId) : c.recipientIds.includes(uid)));
    const relationships = Object.values(db.relationships[uid] ?? {});
    const userIds = new Set<ID>([uid]);
    servers.forEach((s) => s.memberIds.forEach((m) => userIds.add(m)));
    channels.forEach((c) => c.recipientIds.forEach((r) => userIds.add(r)));
    relationships.forEach((r) => userIds.add(r.userId));
    const channelIds = new Set(channels.map((c) => c.id));
    return {
      me: meOf(db, db.users[uid]),
      users: [...userIds].filter((id) => db.users[id]).map((id) => publicUser(db, db.users[id])),
      servers,
      channels,
      relationships,
      voiceStates: Object.values(db.voice).filter((v) => channelIds.has(v.channelId)),
    };
  }

  // ── users ─────────────────────────────────────────────

  async updateMe(patch: ProfilePatch): Promise<Me> {
    const uid = this.requireUid();
    const [me, pub] = this.tx((db) => {
      const rec = db.users[uid];
      const lim = limitsFor(rec.premium);
      const next: ProfilePatch = { ...patch };
      if (next.username !== undefined) {
        next.username = next.username.trim().toLowerCase();
        if (next.username !== rec.username) {
          const err = validateUsername(next.username);
          if (err) throw new ApiError(err);
          if (Object.values(db.users).some((u) => u.username === next.username && u.id !== uid)) throw new ApiError('That username is already taken');
        }
      }
      if (next.displayName !== undefined) {
        next.displayName = next.displayName.trim();
        if (!next.displayName) throw new ApiError('Display name cannot be empty');
        if (next.displayName.length > 32) throw new ApiError('Display name must be 32 characters or fewer');
      }
      if (next.bio !== undefined && next.bio.length > 190) throw new ApiError('Bio must be 190 characters or fewer');
      if (next.pronouns !== undefined && next.pronouns.length > 40) throw new ApiError('Pronouns must be 40 characters or fewer');
      if (next.customStatus !== undefined && next.customStatus.length > 128) throw new ApiError('Custom status is too long');
      if (next.bannerUrl && !lim.banner) throw new ApiError(`Profile banners are a ${PREMIUM_NAME} perk`);
      if (next.themeColors && !lim.profileTheme) throw new ApiError(`Profile themes are a ${PREMIUM_NAME} perk`);
      if (next.avatarUrl?.startsWith('data:image/gif') && !lim.animatedAvatar) throw new ApiError(`Animated avatars are a ${PREMIUM_NAME} perk`);
      Object.assign(rec, next);
      return [meOf(db, rec), publicUser(db, rec)] as const;
    });
    this.emit({ t: 'ME_UPDATE', d: me }, [uid]);
    this.emit({ t: 'USER_UPDATE', d: pub }, '*');
    return me;
  }

  async checkUsername(username: string) {
    const name = username.trim().toLowerCase();
    const err = validateUsername(name);
    if (err) return { available: false, reason: err };
    const db = this.read();
    const taken = Object.values(db.users).some((u) => u.username === name && u.id !== this.uid);
    return taken ? { available: false, reason: 'That username is already taken' } : { available: true };
  }

  async getUser(id: ID): Promise<User> {
    const db = this.read();
    const u = db.users[id];
    if (!u) throw new ApiError('Unknown user', 404);
    return publicUser(db, u);
  }

  async uploadFile(file: File | Blob, purpose: UploadPurpose): Promise<Attachment> {
    const uid = this.requireUid();
    return inlineUpload(file, purpose, limitsFor(this.read().users[uid].premium));
  }

  // ── servers ───────────────────────────────────────────

  async createServer(input: { name: string; iconUrl?: string | null }): Promise<Server> {
    const uid = this.requireUid();
    const name = input.name.trim();
    if (name.length < 2 || name.length > 100) throw new ApiError('Server name must be 2–100 characters');
    await sleep(150);
    const out = this.tx((db) => {
      const server: Server = { id: newId(), name, iconUrl: input.iconUrl ?? null, ownerId: uid, memberIds: [uid], createdAt: Date.now() };
      const text: Channel = { id: newId(), type: 'text', serverId: server.id, name: 'general', topic: '', position: 0, recipientIds: [], lastMessageAt: 0 };
      const voice: Channel = { id: newId(), type: 'voice', serverId: server.id, name: 'General', topic: '', position: 1, recipientIds: [], lastMessageAt: 0 };
      db.servers[server.id] = server;
      db.channels[text.id] = text;
      db.channels[voice.id] = voice;
      return { server, channels: [text, voice], users: [publicUser(db, db.users[uid])] };
    });
    this.emit({ t: 'SERVER_CREATE', d: out }, [uid]);
    return out.server;
  }

  async updateServer(id: ID, patch: { name?: string; iconUrl?: string | null }): Promise<Server> {
    const uid = this.requireUid();
    const server = this.tx((db) => {
      const s = this.ownedServer(db, uid, id);
      if (patch.name !== undefined) {
        const name = patch.name.trim();
        if (name.length < 2 || name.length > 100) throw new ApiError('Server name must be 2–100 characters');
        s.name = name;
      }
      if (patch.iconUrl !== undefined) s.iconUrl = patch.iconUrl;
      return s;
    });
    this.emit({ t: 'SERVER_UPDATE', d: server }, server.memberIds);
    return server;
  }

  async deleteServer(id: ID) {
    const uid = this.requireUid();
    const [members, voiceLeft] = this.tx((db) => {
      const s = this.ownedServer(db, uid, id);
      const left: ID[] = [];
      for (const c of Object.values(db.channels)) {
        if (c.serverId !== id) continue;
        delete db.channels[c.id];
        delete db.messages[c.id];
      }
      for (const v of Object.values(db.voice)) if (v.serverId === id) (delete db.voice[v.userId], left.push(v.userId));
      for (const [code, sid] of Object.entries(db.invites)) if (sid === id) delete db.invites[code];
      delete db.servers[id];
      return [s.memberIds, left] as const;
    });
    for (const u of voiceLeft) this.emit({ t: 'VOICE_STATE_UPDATE', d: { userId: u, state: null } }, '*');
    this.emit({ t: 'SERVER_DELETE', d: { id } }, members);
  }

  async leaveServer(id: ID) {
    const uid = this.requireUid();
    const [members, wasInVoice] = this.tx((db) => {
      const s = db.servers[id];
      if (!s || !s.memberIds.includes(uid)) throw new ApiError('Unknown server', 404);
      if (s.ownerId === uid) throw new ApiError("You own this server — delete it instead (or transfer it on your real server)");
      const members = [...s.memberIds];
      s.memberIds = s.memberIds.filter((m) => m !== uid);
      const inVoice = db.voice[uid]?.serverId === id;
      if (inVoice) delete db.voice[uid];
      return [members, inVoice] as const;
    });
    if (wasInVoice) this.emit({ t: 'VOICE_STATE_UPDATE', d: { userId: uid, state: null } }, '*');
    this.emit({ t: 'SERVER_MEMBER_REMOVE', d: { serverId: id, userId: uid } }, members);
  }

  async kickMember(serverId: ID, userId: ID) {
    const uid = this.requireUid();
    const members = this.tx((db) => {
      const s = this.ownedServer(db, uid, serverId);
      if (userId === uid) throw new ApiError("You can't kick yourself");
      const members = [...s.memberIds];
      s.memberIds = s.memberIds.filter((m) => m !== userId);
      if (db.voice[userId]?.serverId === serverId) delete db.voice[userId];
      return members;
    });
    this.emit({ t: 'VOICE_STATE_UPDATE', d: { userId, state: null } }, '*');
    this.emit({ t: 'SERVER_MEMBER_REMOVE', d: { serverId, userId } }, members);
  }

  async createInvite(serverId: ID) {
    const uid = this.requireUid();
    return this.tx((db) => {
      const s = db.servers[serverId];
      if (!s || !s.memberIds.includes(uid)) throw new ApiError('Unknown server', 404);
      const existing = Object.entries(db.invites).find(([, sid]) => sid === serverId);
      if (existing) return existing[0];
      const code = inviteCode();
      db.invites[code] = serverId;
      return code;
    });
  }

  async joinServer(rawCode: string): Promise<Server> {
    const uid = this.requireUid();
    const code = parseInviteCode(rawCode);
    await sleep(200);
    const result = this.tx((db) => {
      const sid = db.invites[code];
      const s = sid && db.servers[sid];
      if (!s) throw new ApiError('That invite is invalid or has expired', 404);
      if (s.memberIds.includes(uid)) return { server: s, joined: false as const };
      const prevMembers = [...s.memberIds];
      s.memberIds.push(uid);
      const channels = Object.values(db.channels).filter((c) => c.serverId === s.id);
      const firstText = channels.filter((c) => c.type === 'text').sort((a, b) => a.position - b.position)[0];
      let sys: Message | null = null;
      if (firstText) {
        sys = this.makeMessage(firstText.id, uid, '', 'system');
        (db.messages[firstText.id] ??= []).push(sys);
        firstText.lastMessageAt = sys.createdAt;
      }
      return {
        server: s,
        joined: true as const,
        prevMembers,
        channels,
        users: s.memberIds.map((m) => publicUser(db, db.users[m])),
        me: publicUser(db, db.users[uid]),
        sys,
      };
    });
    if (result.joined) {
      this.emit({ t: 'SERVER_MEMBER_ADD', d: { serverId: result.server.id, user: result.me } }, result.prevMembers);
      this.emit({ t: 'SERVER_CREATE', d: { server: result.server, channels: result.channels, users: result.users } }, [uid]);
      if (result.sys) this.emit({ t: 'MESSAGE_CREATE', d: result.sys }, result.server.memberIds);
    }
    return result.server;
  }

  async listMembers(serverId: ID): Promise<User[]> {
    const uid = this.requireUid();
    const db = this.read();
    const s = db.servers[serverId];
    if (!s || !s.memberIds.includes(uid)) throw new ApiError('Unknown server', 404);
    return s.memberIds.filter((id) => db.users[id]).map((id) => publicUser(db, db.users[id]));
  }

  // ── channels ──────────────────────────────────────────

  async createChannel(serverId: ID, input: { name: string; type: 'text' | 'voice'; topic?: string }): Promise<Channel> {
    const uid = this.requireUid();
    const [ch, members] = this.tx((db) => {
      const s = this.ownedServer(db, uid, serverId);
      const name = input.type === 'text' ? slugChannelName(input.name) : input.name.trim().slice(0, 100);
      if (!name) throw new ApiError('Give the channel a name');
      const siblings = Object.values(db.channels).filter((c) => c.serverId === serverId);
      const ch: Channel = {
        id: newId(),
        type: input.type,
        serverId,
        name,
        topic: input.topic?.trim() ?? '',
        position: siblings.reduce((m, c) => Math.max(m, c.position), -1) + 1,
        recipientIds: [],
        lastMessageAt: 0,
      };
      db.channels[ch.id] = ch;
      return [ch, s.memberIds] as const;
    });
    this.emit({ t: 'CHANNEL_CREATE', d: { channel: ch } }, members);
    return ch;
  }

  async updateChannel(id: ID, patch: { name?: string; topic?: string }): Promise<Channel> {
    const uid = this.requireUid();
    const [ch, members] = this.tx((db) => {
      const ch = this.channelFor(db, uid, id);
      if (!ch.serverId) throw new ApiError("DMs can't be renamed");
      const s = this.ownedServer(db, uid, ch.serverId);
      if (patch.name !== undefined) {
        const name = ch.type === 'text' ? slugChannelName(patch.name) : patch.name.trim();
        if (!name) throw new ApiError('Give the channel a name');
        ch.name = name;
      }
      if (patch.topic !== undefined) ch.topic = patch.topic.trim().slice(0, 1024);
      return [ch, s.memberIds] as const;
    });
    this.emit({ t: 'CHANNEL_UPDATE', d: ch }, members);
    return ch;
  }

  async deleteChannel(id: ID) {
    const uid = this.requireUid();
    const [serverId, members, voiceLeft] = this.tx((db) => {
      const ch = this.channelFor(db, uid, id);
      if (!ch.serverId) throw new ApiError("DMs can't be deleted");
      const s = this.ownedServer(db, uid, ch.serverId);
      if (ch.type === 'text' && Object.values(db.channels).filter((c) => c.serverId === s.id && c.type === 'text').length <= 1) {
        throw new ApiError('A server needs at least one text channel');
      }
      const left = Object.values(db.voice).filter((v) => v.channelId === id).map((v) => v.userId);
      left.forEach((u) => delete db.voice[u]);
      delete db.channels[id];
      delete db.messages[id];
      return [s.id, s.memberIds, left] as const;
    });
    for (const u of voiceLeft) this.emit({ t: 'VOICE_STATE_UPDATE', d: { userId: u, state: null } }, '*');
    this.emit({ t: 'CHANNEL_DELETE', d: { id, serverId } }, members);
  }

  async openDM(userId: ID): Promise<Channel> {
    const uid = this.requireUid();
    if (userId === uid) throw new ApiError("You can't DM yourself");
    const [ch, users, created] = this.tx((db) => {
      if (!db.users[userId]) throw new ApiError('Unknown user', 404);
      const existing = Object.values(db.channels).find(
        (c) => c.type === 'dm' && c.recipientIds.length === 2 && c.recipientIds.includes(uid) && c.recipientIds.includes(userId),
      );
      const users = [publicUser(db, db.users[uid]), publicUser(db, db.users[userId])];
      if (existing) return [existing, users, false] as const;
      const ch: Channel = { id: newId(), type: 'dm', serverId: null, name: '', topic: '', position: 0, recipientIds: [uid, userId], lastMessageAt: 0 };
      db.channels[ch.id] = ch;
      return [ch, users, true] as const;
    });
    if (created) this.emit({ t: 'CHANNEL_CREATE', d: { channel: ch, users } }, [uid]);
    return ch;
  }

  // ── messages ──────────────────────────────────────────

  private makeMessage(channelId: ID, authorId: ID, content: string, kind: Message['kind'] = 'default'): Message {
    return { id: newId(), channelId, authorId, content, kind, createdAt: Date.now(), editedAt: null, replyToId: null, attachments: [], reactions: [] };
  }

  async getMessages(channelId: ID, opts: { before?: ID; limit?: number } = {}): Promise<Message[]> {
    const uid = this.requireUid();
    await sleep(120);
    const db = this.read();
    this.channelFor(db, uid, channelId);
    const all = db.messages[channelId] ?? [];
    const limit = Math.min(opts.limit ?? 50, 100);
    let end = all.length;
    if (opts.before) {
      const idx = all.findIndex((m) => m.id === opts.before);
      end = idx === -1 ? 0 : idx;
    }
    return all.slice(Math.max(0, end - limit), end);
  }

  async sendMessage(channelId: ID, input: { content: string; replyToId?: ID | null; attachments?: Attachment[]; nonce: string }): Promise<Message> {
    const uid = this.requireUid();
    const content = input.content.trim();
    const attachments = input.attachments ?? [];
    if (!content && attachments.length === 0) throw new ApiError('Message is empty');
    const { msg, members, firstInDM, dmUsers, ch } = this.tx((db) => {
      const ch = this.channelFor(db, uid, channelId);
      if (ch.type === 'voice') throw new ApiError("You can't send messages in a voice channel");
      const lim = limitsFor(db.users[uid].premium);
      if (content.length > lim.maxMessageLength) {
        throw new ApiError(`Messages can be up to ${lim.maxMessageLength.toLocaleString()} characters${lim.maxMessageLength < 4000 ? ` (4,000 with ${PREMIUM_NAME})` : ''}`);
      }
      if (ch.type === 'dm') {
        const other = ch.recipientIds.find((r) => r !== uid)!;
        if (this.rel(db, other, uid)?.type === 'blocked' || this.rel(db, uid, other)?.type === 'blocked') {
          throw new ApiError("Your message could not be delivered. This usually means you don't share a server or the recipient only accepts messages from friends.");
        }
      }
      const msg: Message = { ...this.makeMessage(channelId, uid, content), attachments, replyToId: input.replyToId ?? null, nonce: input.nonce };
      const firstInDM = ch.serverId === null && ch.lastMessageAt === 0;
      (db.messages[channelId] ??= []).push(msg);
      ch.lastMessageAt = msg.createdAt;
      const dmUsers = ch.serverId === null ? ch.recipientIds.map((r) => publicUser(db, db.users[r])) : [];
      return { msg, members: this.audience(db, ch), firstInDM, dmUsers, ch: { ...ch } };
    });
    if (firstInDM) this.emit({ t: 'CHANNEL_CREATE', d: { channel: ch, users: dmUsers } }, members.filter((m) => m !== uid));
    this.emit({ t: 'CHANNEL_UPDATE', d: ch }, members);
    this.emit({ t: 'MESSAGE_CREATE', d: msg }, members);
    this.maybeDemoReply(ch, msg);
    return msg;
  }

  async editMessage(channelId: ID, messageId: ID, content: string): Promise<Message> {
    const uid = this.requireUid();
    const text = content.trim();
    if (!text) throw new ApiError('Message is empty');
    const [msg, members] = this.tx((db) => {
      const ch = this.channelFor(db, uid, channelId);
      const m = db.messages[channelId]?.find((x) => x.id === messageId);
      if (!m) throw new ApiError('Unknown message', 404);
      if (m.authorId !== uid) throw new ApiError('You can only edit your own messages', 403);
      const lim = limitsFor(db.users[uid].premium);
      if (text.length > lim.maxMessageLength) throw new ApiError(`Messages can be up to ${lim.maxMessageLength} characters`);
      m.content = text;
      m.editedAt = Date.now();
      return [m, this.audience(db, ch)] as const;
    });
    this.emit({ t: 'MESSAGE_UPDATE', d: msg }, members);
    return msg;
  }

  async deleteMessage(channelId: ID, messageId: ID) {
    const uid = this.requireUid();
    const members = this.tx((db) => {
      const ch = this.channelFor(db, uid, channelId);
      const list = db.messages[channelId] ?? [];
      const m = list.find((x) => x.id === messageId);
      if (!m) throw new ApiError('Unknown message', 404);
      const isOwner = ch.serverId && db.servers[ch.serverId]?.ownerId === uid;
      if (m.authorId !== uid && !isOwner) throw new ApiError("You can't delete that message", 403);
      db.messages[channelId] = list.filter((x) => x.id !== messageId);
      return this.audience(db, ch);
    });
    this.emit({ t: 'MESSAGE_DELETE', d: { id: messageId, channelId } }, members);
  }

  private react(channelId: ID, messageId: ID, emoji: string, add: boolean) {
    const uid = this.requireUid();
    const [msg, members] = this.tx((db) => {
      const ch = this.channelFor(db, uid, channelId);
      const m = db.messages[channelId]?.find((x) => x.id === messageId);
      if (!m) throw new ApiError('Unknown message', 404);
      let r = m.reactions.find((x) => x.emoji === emoji);
      if (add) {
        if (!r) {
          if (m.reactions.length >= 20) throw new ApiError('Too many reactions on this message');
          r = { emoji, userIds: [] };
          m.reactions.push(r);
        }
        if (!r.userIds.includes(uid)) r.userIds.push(uid);
      } else if (r) {
        r.userIds = r.userIds.filter((u) => u !== uid);
        if (r.userIds.length === 0) m.reactions = m.reactions.filter((x) => x !== r);
      }
      return [m, this.audience(db, ch)] as const;
    });
    this.emit({ t: 'MESSAGE_UPDATE', d: msg }, members);
  }

  async addReaction(channelId: ID, messageId: ID, emoji: string) {
    this.react(channelId, messageId, emoji, true);
  }

  async removeReaction(channelId: ID, messageId: ID, emoji: string) {
    this.react(channelId, messageId, emoji, false);
  }

  async sendTyping(channelId: ID) {
    const uid = this.requireUid();
    const db = this.read();
    const ch = this.channelFor(db, uid, channelId);
    this.emit({ t: 'TYPING_START', d: { channelId, userId: uid } }, this.audience(db, ch).filter((m) => m !== uid));
  }

  /** Seeded accounts answer DMs and @mentions so the app feels alive in demo mode. */
  private maybeDemoReply(ch: Channel, trigger: Message) {
    const db = this.read();
    const me = db.users[trigger.authorId];
    if (!me || me.demo || me.bot) return;
    let responder: UserRecord | undefined;
    if (ch.type === 'dm') {
      const other = db.users[ch.recipientIds.find((r) => r !== me.id) ?? ''];
      if (other && (other.demo || other.bot)) responder = other;
    } else {
      const members = this.audience(db, ch);
      responder = Object.values(db.users).find(
        (u) => (u.demo || u.bot) && members.includes(u.id) && new RegExp(`@${u.username.replace('.', '\\.')}\\b`, 'i').test(trigger.content),
      );
    }
    if (!responder) return;
    const who = responder;
    const text = trigger.content.toLowerCase();
    let reply: string;
    if (who.bot) {
      reply = /help|\?/.test(text)
        ? `Here's what I know 🤖\n• Invite code \`pixelpals\` joins another server\n• **Settings → ${PREMIUM_NAME}** shows premium perks\n• Open a second tab as another account to test calls`
        : "beep boop 🤖 I'm just the house bot. Ask me for **help** any time.";
    } else if (/\b(call|voice|video|ring)\b/.test(text)) {
      reply = "I'm a demo account so I can't pick up 😅 open a new tab, sign in as someone else and call yourself!";
    } else if (/\b(hi|hey|hello|yo|sup|hiya)\b/.test(text)) {
      reply = `hey ${me.displayName}! 👋`;
    } else if (text.includes('?')) {
      reply = ['good question — what do you think?', 'honestly no idea 😅', 'yes. absolutely. no notes.', 'ask me again after coffee'][Math.floor(Math.random() * 4)];
    } else {
      reply = DEMO_LINES[Math.floor(Math.random() * DEMO_LINES.length)];
    }
    const members = this.audience(db, ch);
    setTimeout(() => this.emit({ t: 'TYPING_START', d: { channelId: ch.id, userId: who.id } }, members), 600);
    setTimeout(
      () => {
        try {
          const msg = this.tx((db2) => {
            const c = db2.channels[ch.id];
            if (!c) return null;
            const m = this.makeMessage(ch.id, who.id, reply);
            if (ch.type !== 'dm') m.replyToId = trigger.id;
            (db2.messages[ch.id] ??= []).push(m);
            c.lastMessageAt = m.createdAt;
            return m;
          });
          if (msg) this.emit({ t: 'MESSAGE_CREATE', d: msg }, members);
        } catch {
          /* ignore */
        }
      },
      1800 + Math.random() * 1400,
    );
  }

  // ── relationships ─────────────────────────────────────

  private relEvent(db: MockDB, owner: ID, other: ID): GatewayEvent {
    const r = this.rel(db, owner, other);
    return r ? { t: 'RELATIONSHIP_UPDATE', d: { relationship: r, user: publicUser(db, db.users[other]) } } : { t: 'RELATIONSHIP_REMOVE', d: { userId: other } };
  }

  async sendFriendRequest(username: string) {
    const uid = this.requireUid();
    const name = username.trim().replace(/^@/, '').toLowerCase();
    await sleep(150);
    const [events, target] = this.tx((db) => {
      const target = Object.values(db.users).find((u) => u.username === name);
      if (!target) throw new ApiError("Hm, that didn't work. Double check the username is correct.", 404);
      if (target.id === uid) throw new ApiError("You can't add yourself (but we love the confidence)");
      if (target.bot) throw new ApiError("Bots can't be added as friends");
      const mine = this.rel(db, uid, target.id);
      const theirs = this.rel(db, target.id, uid);
      if (mine?.type === 'friend') throw new ApiError("You're already friends with that user!");
      if (mine?.type === 'outgoing') throw new ApiError('You already sent them a request');
      if (theirs?.type === 'blocked') throw new ApiError("Hm, that didn't work. Double check the username is correct.", 404);
      if (mine?.type === 'incoming') {
        this.setRel(db, uid, target.id, 'friend');
        this.setRel(db, target.id, uid, 'friend');
      } else {
        this.setRel(db, uid, target.id, 'outgoing');
        this.setRel(db, target.id, uid, 'incoming');
      }
      return [
        [
          [this.relEvent(db, uid, target.id), [uid]],
          [this.relEvent(db, target.id, uid), [target.id]],
        ] as [GatewayEvent, Audience][],
        target,
      ] as const;
    });
    events.forEach(([e, to]) => this.emit(e, to));
    if (target.demo) setTimeout(() => this.acceptAs(target.id, uid), 1500);
  }

  private acceptAs(accepter: ID, requester: ID) {
    try {
      const events = this.tx((db) => {
        if (this.rel(db, accepter, requester)?.type !== 'incoming') return [];
        this.setRel(db, accepter, requester, 'friend');
        this.setRel(db, requester, accepter, 'friend');
        return [
          [this.relEvent(db, accepter, requester), [accepter]],
          [this.relEvent(db, requester, accepter), [requester]],
        ] as [GatewayEvent, Audience][];
      });
      events.forEach(([e, to]) => this.emit(e, to));
    } catch {
      /* ignore */
    }
  }

  async acceptFriend(userId: ID) {
    const uid = this.requireUid();
    if (this.rel(this.read(), uid, userId)?.type !== 'incoming') throw new ApiError('No pending request from that user');
    this.acceptAs(uid, userId);
  }

  async removeRelationship(userId: ID) {
    const uid = this.requireUid();
    const events = this.tx((db) => {
      const mine = this.rel(db, uid, userId);
      if (!mine) return [];
      this.setRel(db, uid, userId, null);
      const out: [GatewayEvent, Audience][] = [[this.relEvent(db, uid, userId), [uid]]];
      if (mine.type !== 'blocked' && this.rel(db, userId, uid)?.type !== 'blocked') {
        this.setRel(db, userId, uid, null);
        out.push([this.relEvent(db, userId, uid), [userId]]);
      }
      return out;
    });
    events.forEach(([e, to]) => this.emit(e, to));
  }

  async blockUser(userId: ID) {
    const uid = this.requireUid();
    const events = this.tx((db) => {
      if (!db.users[userId]) throw new ApiError('Unknown user', 404);
      this.setRel(db, uid, userId, 'blocked');
      const out: [GatewayEvent, Audience][] = [[this.relEvent(db, uid, userId), [uid]]];
      if (this.rel(db, userId, uid)?.type !== 'blocked') {
        this.setRel(db, userId, uid, null);
        out.push([this.relEvent(db, userId, uid), [userId]]);
      }
      return out;
    });
    events.forEach(([e, to]) => this.emit(e, to));
  }

  // ── voice / calls ─────────────────────────────────────

  updateVoiceState(input: VoiceStateInput) {
    const uid = this.uid;
    if (!uid) return;
    const result = this.tx((db) => {
      const prev = db.voice[uid];
      if (!input.channelId) {
        delete db.voice[uid];
        return { state: null, ring: null };
      }
      const ch = this.channelFor(db, uid, input.channelId);
      if (ch.type === 'text') throw new ApiError("That's not a voice channel");
      const joining = prev?.channelId !== ch.id;
      const state: VoiceState = {
        userId: uid,
        channelId: ch.id,
        serverId: ch.serverId,
        muted: input.muted,
        deafened: input.deafened,
        video: input.video,
        screen: input.screen,
        joinedAt: joining ? Date.now() : prev!.joinedAt,
      };
      db.voice[uid] = state;
      let ring: { others: ID[]; msg: Message; demo: UserRecord | undefined; users: User[] } | null = null;
      if (joining && ch.serverId === null) {
        const others = ch.recipientIds.filter((r) => r !== uid);
        const alreadyInCall = others.some((o) => db.voice[o]?.channelId === ch.id);
        if (!alreadyInCall) {
          const msg = this.makeMessage(ch.id, uid, '', 'call');
          (db.messages[ch.id] ??= []).push(msg);
          ch.lastMessageAt = msg.createdAt;
          ring = {
            others,
            msg,
            demo: others.map((o) => db.users[o]).find((u) => u?.demo || u?.bot),
            users: ch.recipientIds.filter((r) => db.users[r]).map((r) => publicUser(db, db.users[r])),
          };
        }
      }
      return { state, ring, ch: { ...ch } };
    });
    this.emit({ t: 'VOICE_STATE_UPDATE', d: { userId: uid, state: result.state } }, '*');
    if (result.ring && result.state) {
      const { others, msg, demo, users } = result.ring;
      const channelId = result.state.channelId;
      // The callee may never have opened this DM: send it first so the call has somewhere to live.
      if (result.ch) this.emit({ t: 'CHANNEL_CREATE', d: { channel: result.ch, users } }, others);
      this.emit({ t: 'MESSAGE_CREATE', d: msg }, [uid, ...others]);
      this.emit({ t: 'CALL_RING', d: { channelId, callerId: uid } }, others);
      if (demo) {
        setTimeout(() => this.emit({ t: 'CALL_SIGNAL', d: { type: 'decline', from: demo.id, to: uid, channelId } }, [uid]), 3500);
      }
    }
  }

  sendSignal(signal: CallSignal) {
    const uid = this.uid;
    if (!uid) return;
    // A real server must overwrite `from` with the authenticated user.
    this.emit({ t: 'CALL_SIGNAL', d: { ...signal, from: uid } }, [signal.to]);
  }

  // ── premium ───────────────────────────────────────────

  async getPlans(): Promise<PremiumPlan[]> {
    return PLANS;
  }

  async subscribe(tier: Exclude<PremiumTier, 'none'>) {
    await sleep(600);
    this.setPremium(tier);
    return {};
  }

  async cancelSubscription() {
    await sleep(300);
    this.setPremium('none');
  }

  private setPremium(tier: PremiumTier) {
    const uid = this.requireUid();
    const [me, pub] = this.tx((db) => {
      const rec = db.users[uid];
      rec.premium = tier;
      if (tier === 'none') {
        rec.premiumSince = null;
        rec.badges = rec.badges.filter((b) => b !== 'premium');
      } else {
        rec.premiumSince ??= Date.now();
        if (!rec.badges.includes('premium')) rec.badges = [...rec.badges, 'premium'];
      }
      const lim = limitsFor(tier);
      if (!lim.banner) rec.bannerUrl = null;
      if (!lim.profileTheme) rec.themeColors = null;
      if (!lim.animatedAvatar && rec.avatarUrl?.startsWith('data:image/gif')) rec.avatarUrl = null;
      return [meOf(db, rec), publicUser(db, rec)] as const;
    });
    this.emit({ t: 'ME_UPDATE', d: me }, [uid]);
    this.emit({ t: 'USER_UPDATE', d: pub }, '*');
  }
}

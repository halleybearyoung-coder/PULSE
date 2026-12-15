/**
 * Client for your real server. Implements the contract in docs/API.md:
 *   - REST (JSON) at VITE_API_URL with `Authorization: Bearer <token>`
 *   - a WebSocket gateway at VITE_GATEWAY_URL that sends `{ t, d }` events
 *     and accepts `{ op, d }` commands.
 */
import { appUrl, config } from '../../config';
import { parseInviteCode } from '../../lib/invite';
import type { Backend, GatewayStatus, UploadPurpose } from '../backend';
import { ApiError, AuthError } from '../errors';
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
  ProfilePatch,
  Server,
  User,
  VoiceStateInput,
} from '../../types';

const TOKEN_KEY = 'pulse.token';
const HEARTBEAT_MS = 30_000;

type ClientOp =
  | { op: 'identify'; d: { token: string } }
  | { op: 'heartbeat'; d: null }
  | { op: 'voice_state'; d: VoiceStateInput }
  | { op: 'signal'; d: CallSignal };

export class RemoteBackend implements Backend {
  readonly kind = 'remote' as const;
  private token: string | null = localStorage.getItem(TOKEN_KEY);
  private ws: WebSocket | null = null;
  private outbox: ClientOp[] = [];
  private identified = false;

  // ── HTTP ──────────────────────────────────────────────

  private async req<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    const isForm = body instanceof FormData;
    if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
    let res: Response;
    try {
      res = await fetch(config.apiUrl + path, {
        method,
        headers,
        body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(`Can't reach the server at ${config.apiUrl}`, 0);
    }
    if (res.status === 401) {
      this.setToken(null);
      throw new AuthError();
    }
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { message?: string; code?: string } | null;
      throw new ApiError(err?.message ?? `Request failed (${res.status})`, res.status, err?.code);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  private setToken(token: string | null) {
    this.token = token;
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }

  // ── auth ──────────────────────────────────────────────

  async restoreSession() {
    return !!this.token;
  }

  async signInWithGoogle(idToken: string) {
    const r = await this.req<{ token: string }>('POST', '/auth/google', { idToken });
    this.setToken(r.token);
  }

  async signOut() {
    await this.req('POST', '/auth/logout').catch(() => {});
    this.setToken(null);
    this.ws?.close(1000);
    this.ws = null;
  }

  // ── gateway ───────────────────────────────────────────

  connect(onEvent: (e: GatewayEvent) => void, onStatus?: (s: GatewayStatus) => void) {
    let closed = false;
    let attempt = 0;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const open = () => {
      if (!this.token) {
        onStatus?.('closed');
        return;
      }
      onStatus?.(attempt === 0 ? 'connecting' : 'reconnecting');
      const ws = new WebSocket(config.gatewayUrl);
      this.ws = ws;
      this.identified = false;

      ws.onopen = () => {
        // Send the token as the first frame rather than in the URL so it doesn't end up in logs.
        ws.send(JSON.stringify({ op: 'identify', d: { token: this.token ?? '' } } satisfies ClientOp));
        heartbeat = setInterval(() => this.rawSend({ op: 'heartbeat', d: null }), HEARTBEAT_MS);
      };
      ws.onmessage = (ev) => {
        let event: GatewayEvent;
        try {
          event = JSON.parse(ev.data as string) as GatewayEvent;
        } catch {
          return;
        }
        if (event.t === 'READY') {
          attempt = 0;
          this.identified = true;
          onStatus?.('connected');
          const queued = this.outbox.splice(0);
          queued.forEach((op) => this.rawSend(op));
        }
        onEvent(event);
      };
      ws.onclose = (ev) => {
        clearInterval(heartbeat);
        this.identified = false;
        if (closed) return;
        // 4001 = the server rejected our token
        if (ev.code === 4001) {
          this.setToken(null);
          onStatus?.('closed');
          window.dispatchEvent(new CustomEvent('pulse:auth-expired'));
          return;
        }
        attempt++;
        onStatus?.('reconnecting');
        const delay = Math.min(30_000, 500 * 2 ** attempt) * (0.75 + Math.random() * 0.5);
        retryTimer = setTimeout(open, delay);
      };
    };

    open();
    return () => {
      closed = true;
      clearTimeout(retryTimer);
      clearInterval(heartbeat);
      this.ws?.close(1000);
      this.ws = null;
    };
  }

  private rawSend(op: ClientOp) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(op));
  }

  private send(op: ClientOp) {
    if (this.identified && this.ws?.readyState === WebSocket.OPEN) this.rawSend(op);
    else this.outbox.push(op);
  }

  // ── users ─────────────────────────────────────────────

  updateMe(patch: ProfilePatch) {
    return this.req<Me>('PATCH', '/users/@me', patch);
  }

  checkUsername(username: string) {
    return this.req<{ available: boolean; reason?: string }>('GET', `/users/check-username?username=${encodeURIComponent(username)}`);
  }

  getUser(id: ID) {
    return this.req<User>('GET', `/users/${id}`);
  }

  uploadFile(file: File | Blob, purpose: UploadPurpose) {
    const form = new FormData();
    form.append('file', file, file instanceof File ? file.name : purpose);
    form.append('purpose', purpose);
    return this.req<Attachment>('POST', '/uploads', form);
  }

  // ── servers ───────────────────────────────────────────

  createServer(input: { name: string; iconUrl?: string | null }) {
    return this.req<Server>('POST', '/servers', input);
  }
  updateServer(id: ID, patch: { name?: string; iconUrl?: string | null }) {
    return this.req<Server>('PATCH', `/servers/${id}`, patch);
  }
  deleteServer(id: ID) {
    return this.req<void>('DELETE', `/servers/${id}`);
  }
  leaveServer(id: ID) {
    return this.req<void>('DELETE', `/servers/${id}/members/@me`);
  }
  kickMember(serverId: ID, userId: ID) {
    return this.req<void>('DELETE', `/servers/${serverId}/members/${userId}`);
  }
  async createInvite(serverId: ID) {
    return (await this.req<{ code: string }>('POST', `/servers/${serverId}/invites`)).code;
  }
  joinServer(code: string) {
    const clean = parseInviteCode(code);
    return this.req<Server>('POST', `/invites/${encodeURIComponent(clean)}`);
  }
  listMembers(serverId: ID) {
    return this.req<User[]>('GET', `/servers/${serverId}/members`);
  }

  // ── channels ──────────────────────────────────────────

  createChannel(serverId: ID, input: { name: string; type: 'text' | 'voice'; topic?: string }) {
    return this.req<Channel>('POST', `/servers/${serverId}/channels`, input);
  }
  updateChannel(id: ID, patch: { name?: string; topic?: string }) {
    return this.req<Channel>('PATCH', `/channels/${id}`, patch);
  }
  deleteChannel(id: ID) {
    return this.req<void>('DELETE', `/channels/${id}`);
  }
  openDM(userId: ID) {
    return this.req<Channel>('POST', '/users/@me/channels', { recipientId: userId });
  }

  // ── messages ──────────────────────────────────────────

  getMessages(channelId: ID, opts: { before?: ID; limit?: number } = {}) {
    const q = new URLSearchParams({ limit: String(opts.limit ?? 50) });
    if (opts.before) q.set('before', opts.before);
    return this.req<Message[]>('GET', `/channels/${channelId}/messages?${q}`);
  }
  sendMessage(channelId: ID, input: { content: string; replyToId?: ID | null; attachments?: Attachment[]; nonce: string }) {
    return this.req<Message>('POST', `/channels/${channelId}/messages`, input);
  }
  editMessage(channelId: ID, messageId: ID, content: string) {
    return this.req<Message>('PATCH', `/channels/${channelId}/messages/${messageId}`, { content });
  }
  deleteMessage(channelId: ID, messageId: ID) {
    return this.req<void>('DELETE', `/channels/${channelId}/messages/${messageId}`);
  }
  addReaction(channelId: ID, messageId: ID, emoji: string) {
    return this.req<void>('PUT', `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`);
  }
  removeReaction(channelId: ID, messageId: ID, emoji: string) {
    return this.req<void>('DELETE', `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`);
  }
  sendTyping(channelId: ID) {
    return this.req<void>('POST', `/channels/${channelId}/typing`);
  }

  // ── friends ───────────────────────────────────────────

  sendFriendRequest(username: string) {
    return this.req<void>('POST', '/users/@me/relationships', { username: username.trim().replace(/^@/, '') });
  }
  acceptFriend(userId: ID) {
    return this.req<void>('PUT', `/users/@me/relationships/${userId}`, { type: 'friend' });
  }
  removeRelationship(userId: ID) {
    return this.req<void>('DELETE', `/users/@me/relationships/${userId}`);
  }
  blockUser(userId: ID) {
    return this.req<void>('PUT', `/users/@me/relationships/${userId}`, { type: 'blocked' });
  }

  // ── voice / calls ─────────────────────────────────────

  updateVoiceState(state: VoiceStateInput) {
    this.send({ op: 'voice_state', d: state });
  }
  sendSignal(signal: CallSignal) {
    this.send({ op: 'signal', d: signal });
  }

  // ── premium ───────────────────────────────────────────

  getPlans() {
    return this.req<PremiumPlan[]>('GET', '/billing/plans');
  }
  subscribe(tier: Exclude<PremiumTier, 'none'>) {
    return this.req<{ checkoutUrl?: string }>('POST', '/billing/checkout', {
      tier,
      successUrl: `${appUrl()}?premium=success`,
      cancelUrl: `${appUrl()}?premium=cancelled`,
    });
  }
  cancelSubscription() {
    return this.req<void>('POST', '/billing/cancel');
  }
}

# Pulse server contract

This is everything the client expects from your server. Implement it and set `VITE_BACKEND=remote` — no client changes needed. The shapes (`User`, `Message`, …) are defined once in [`src/types.ts`](../src/types.ts); treat that file as the schema.

- **REST**: JSON over HTTPS at `VITE_API_URL`. Every request except `POST /auth/google` sends `Authorization: Bearer <token>`.
- **Gateway**: one WebSocket per tab at `VITE_GATEWAY_URL` for realtime events and call signalling.
- **Errors**: any non-2xx with body `{ "message": "Human readable", "code"?: "optional_machine_code" }`. The client shows `message` in a toast. Return `401` when the token is invalid — the client signs out.
- **IDs**: opaque strings (UUIDs or snowflakes). Timestamps are Unix **milliseconds**.

Reference implementation of every rule below: [`src/api/mock/MockBackend.ts`](../src/api/mock/MockBackend.ts). It runs in the browser, but the permission checks and validation are what your server should do.

---

## 1. Auth (Google)

The client uses Google Identity Services to get an **ID token** (a JWT) and posts it to you.

### `POST /auth/google`
```json
{ "idToken": "eyJhbGciOi..." }
```
→ `200 { "token": "<your session token>" }`

Server must:
1. **Verify the ID token** with Google (e.g. `google-auth-library`'s `verifyIdToken`), with `audience` = your OAuth client ID. Never trust the claims without this.
2. Look up the user by the token's `sub` claim. If none, create one:
   - `displayName` ← `name`, `email` ← `email`, `avatarUrl` ← `picture`
   - `username` ← a free, valid username derived from the email (the user can change it during onboarding)
   - `onboarded: false`
3. Issue your own session token (random 32+ bytes stored server-side, or a signed JWT) and return it.

### `POST /auth/logout` → `204`
Revoke the session token.

---

## 2. Gateway (WebSocket)

Connect to `VITE_GATEWAY_URL`. **The first frame the client sends** is:
```json
{ "op": "identify", "d": { "token": "<session token>" } }
```
If the token is bad, close with code **4001** (the client signs out). Otherwise send `READY` first, then stream events.

### Server → client: `{ "t": EVENT_NAME, "d": payload }`

| Event | Payload | Send to |
|---|---|---|
| `READY` | `{ me, users, servers, channels, relationships, voiceStates }` | the connecting socket |
| `ME_UPDATE` | `Me` | all of that user's sockets |
| `USER_UPDATE` | `User` (public profile, incl. `presence`) | everyone who shares a server, DM or relationship with them |
| `SERVER_CREATE` | `{ server, channels, users }` | the user who created/joined |
| `SERVER_UPDATE` | `Server` | server members |
| `SERVER_DELETE` | `{ id }` | server members |
| `SERVER_MEMBER_ADD` | `{ serverId, user }` | existing members |
| `SERVER_MEMBER_REMOVE` | `{ serverId, userId }` | members **and** the removed user |
| `CHANNEL_CREATE` | `{ channel, users? }` | members (server) / recipients (DM). Include `users` for DMs. |
| `CHANNEL_UPDATE` | `Channel` | same |
| `CHANNEL_DELETE` | `{ id, serverId }` | same |
| `MESSAGE_CREATE` | `Message` (echo the client's `nonce`) | everyone who can see the channel |
| `MESSAGE_UPDATE` | `Message` | same (edits **and** reaction changes) |
| `MESSAGE_DELETE` | `{ id, channelId }` | same |
| `TYPING_START` | `{ channelId, userId }` | channel audience except the typer |
| `RELATIONSHIP_UPDATE` | `{ relationship, user }` (from the receiver's point of view) | the one user it belongs to |
| `RELATIONSHIP_REMOVE` | `{ userId }` | the one user it belongs to |
| `VOICE_STATE_UPDATE` | `{ userId, state: VoiceState \| null }` | everyone who can see that channel |
| `CALL_RING` | `{ channelId, callerId }` | DM recipients not already in the call (send them `CHANNEL_CREATE` for the DM first) |
| `CALL_SIGNAL` | `CallSignal` | only `signal.to` |

`READY.users` = everyone the user shares a server, DM or relationship with (or at least enough to render; the client also calls `GET /servers/:id/members`).

### Client → server: `{ "op": ..., "d": ... }`

| op | d | Server does |
|---|---|---|
| `identify` | `{ token }` | authenticate, send `READY` |
| `heartbeat` | `null` | refresh presence; drop sockets silent for > 60 s |
| `voice_state` | `{ channelId \| null, muted, deafened, video, screen }` | see §6 |
| `signal` | `CallSignal` | **overwrite `from` with the authenticated user**, check both users are in `channelId`, forward as `CALL_SIGNAL` to `to` |

### Presence
A user is `online` while they have at least one socket. `presence` = their chosen `status` (`online` / `idle` / `dnd`), or `offline` when they have no sockets **or** chose `invisible`. Broadcast `USER_UPDATE` when it changes. When the last socket of a user closes, also clear their voice state.

---

## 3. Users

| Method | Path | Body | Returns |
|---|---|---|---|
| `PATCH` | `/users/@me` | `ProfilePatch` | `Me` (+ emit `ME_UPDATE`, `USER_UPDATE`) |
| `GET` | `/users/check-username?username=x` | | `{ available, reason? }` |
| `GET` | `/users/:id` | | `User` |
| `POST` | `/uploads` | multipart: `file`, `purpose` (`avatar`/`banner`/`icon`/`attachment`) | `Attachment` |

Validation for `PATCH /users/@me` (all optional fields):
- `username`: lowercase, `^[a-z0-9_.]{2,32}$`, no `..`, **unique** (use a unique index).
- `displayName`: 1–32 chars after trimming. `bio` ≤ 190. `pronouns` ≤ 40. `customStatus` ≤ 128.
- `status`: `online | idle | dnd | invisible`.
- Premium gates (reject with a 403 message if not allowed): `bannerUrl` and `themeColors` need tier `full`; a GIF `avatarUrl` needs tier `full`.
- Only accept URLs your own `/uploads` returned (or Google avatar URLs) for images.

Uploads: store in object storage (S3/R2/GCS), return a public or signed URL. Enforce size by tier: none 10 MB, basic 50 MB, full 500 MB. Strip EXIF. Include `width`/`height` for images so the client can reserve space.

---

## 4. Servers & channels

| Method | Path | Body | Returns | Who |
|---|---|---|---|---|
| `POST` | `/servers` | `{ name, iconUrl? }` | `Server` | anyone; creates `#general` + a `General` voice channel |
| `PATCH` | `/servers/:id` | `{ name?, iconUrl? }` | `Server` | owner |
| `DELETE` | `/servers/:id` | | `204` | owner |
| `GET` | `/servers/:id/members` | | `User[]` | members |
| `DELETE` | `/servers/:id/members/@me` | | `204` | non-owner members (leave) |
| `DELETE` | `/servers/:id/members/:userId` | | `204` | owner (kick) |
| `POST` | `/servers/:id/invites` | | `{ code }` | members (reuse an existing code if you like) |
| `POST` | `/invites/:code` | | `Server` | anyone; idempotent if already a member |
| `POST` | `/servers/:id/channels` | `{ name, type: 'text'\|'voice', topic? }` | `Channel` | owner |
| `PATCH` | `/channels/:id` | `{ name?, topic? }` | `Channel` | owner |
| `DELETE` | `/channels/:id` | | `204` | owner; keep ≥ 1 text channel |
| `POST` | `/users/@me/channels` | `{ recipientId }` | `Channel` (type `dm`) | anyone; return the existing DM if there is one |

Text channel names are slugged: lowercase, spaces → `-`, only `a-z0-9-_`. Server names 2–100 chars.
When someone joins, post a `kind: "system"` message (empty `content`) in the first text channel.

(The client is built for an owner-only permission model. Add roles later by extending `Server` and checking them here.)

---

## 5. Messages

| Method | Path | Body | Returns |
|---|---|---|---|
| `GET` | `/channels/:id/messages?limit=50&before=<messageId>` | | `Message[]` oldest → newest, at most `limit` (≤ 100) |
| `POST` | `/channels/:id/messages` | `{ content, replyToId?, attachments?, nonce }` | `Message` |
| `PATCH` | `/channels/:id/messages/:mid` | `{ content }` | `Message` (author only; set `editedAt`) |
| `DELETE` | `/channels/:id/messages/:mid` | | `204` (author or server owner) |
| `PUT` | `/channels/:id/messages/:mid/reactions/:emoji/@me` | | `204` |
| `DELETE` | `/channels/:id/messages/:mid/reactions/:emoji/@me` | | `204` |
| `POST` | `/channels/:id/typing` | | `204` (emit `TYPING_START`) |

Rules:
- Must be able to see the channel (server member, or DM recipient). Voice channels have no messages.
- `content` trimmed; empty only if there are attachments. Max length **2,000**, or **4,000** with any premium tier.
- In DMs, refuse if either side has blocked the other.
- Echo `nonce` back on the message and in `MESSAGE_CREATE` — the client uses it to replace its optimistic copy.
- Reactions: ≤ 20 distinct emoji per message. Emit `MESSAGE_UPDATE` with the full message after a change.
- The first message in a new DM should also emit `CHANNEL_CREATE` (with `users`) to the other recipient so it shows up in their list.
- Rate-limit sends (e.g. 5 messages / 5 s per user per channel).

---

## 6. Voice & video calls

The client does **peer-to-peer WebRTC** (full mesh). The server only tracks who is in which call and relays signalling.

### Voice state (`op: voice_state`)
- `channelId: null` → delete the user's voice state.
- Otherwise the channel must be a **voice channel** they can see, or a **DM/group DM** they're in. Save `{ userId, channelId, serverId, muted, deafened, video, screen, joinedAt }` (keep `joinedAt` if they were already in that channel). A user is in at most one call.
- Broadcast `VOICE_STATE_UPDATE`.
- **Ringing**: if the channel is a DM and none of the other recipients are already in it, emit `CHANNEL_CREATE` (with `users`) to the other recipients so they have the DM, post a `kind: "call"` message (author = caller), then send `CALL_RING`.

### Signalling (`op: signal`)
`CallSignal` is one of:
```ts
{ type: 'offer' | 'answer', from, to, channelId, sdp }
{ type: 'ice', from, to, channelId, candidate }
{ type: 'decline', from, to, channelId }
```
Forward unchanged (except forcing `from`) to `to` as `CALL_SIGNAL`. Only forward `offer`/`answer`/`ice` when both users currently have a voice state in `channelId`; `decline` only between DM recipients.

### TURN
Peer-to-peer fails behind strict NATs. Run a TURN server (e.g. [coturn](https://github.com/coturn/coturn)) and put it in `VITE_ICE_SERVERS`. Better: add `GET /voice/ice-servers` that returns short-lived TURN credentials and have the client fetch it.

### Scaling past ~8 people
Mesh means every user uploads a stream to every other user. For big rooms, put an SFU (LiveKit, mediasoup, Janus) behind the same voice-state model and replace `src/calls/CallManager.ts`.

---

## 7. Friends

| Method | Path | Body | Effect |
|---|---|---|---|
| `POST` | `/users/@me/relationships` | `{ username }` | send a request (or accept if they already requested you) |
| `PUT` | `/users/@me/relationships/:userId` | `{ type: 'friend' }` | accept an incoming request |
| `PUT` | `/users/@me/relationships/:userId` | `{ type: 'blocked' }` | block (removes any friendship on their side) |
| `DELETE` | `/users/@me/relationships/:userId` | | unfriend / cancel / ignore / unblock |

Each user has their own row per pair: A→B `outgoing` + B→A `incoming`; both `friend` once accepted; `blocked` is one-sided. Emit `RELATIONSHIP_UPDATE`/`RELATIONSHIP_REMOVE` to each side with **their** view. If the target has blocked the sender, answer with the same "user not found" error as for unknown usernames.

---

## 8. Premium ("Surge")

| Method | Path | Body | Returns |
|---|---|---|---|
| `GET` | `/billing/plans` | | `PremiumPlan[]` |
| `POST` | `/billing/checkout` | `{ tier: 'basic'\|'full', successUrl, cancelUrl }` | `{ checkoutUrl }` |
| `POST` | `/billing/cancel` | | `204` |

Recommended with Stripe:
1. `checkout` creates a Stripe Checkout Session (mode `subscription`, `client_reference_id` = user id) and returns its URL. The client redirects; Stripe sends the user back to `successUrl` (`/?premium=success`).
2. **Only the Stripe webhook** (`checkout.session.completed`, `customer.subscription.updated/deleted`) changes `premium`, `premiumSince` and the `premium` badge, then emits `ME_UPDATE` + `USER_UPDATE`.
3. On downgrade, clear perks the new tier doesn't allow (`bannerUrl`, `themeColors`, GIF avatar).
4. Enforce limits server-side (see `limitsFor` in [`src/lib/premium.ts`](../src/lib/premium.ts)).

---

## 9. Security checklist

- Verify Google ID tokens server-side; never trust client-supplied user ids — derive them from the session.
- Check membership/visibility on **every** REST call and before emitting every event.
- Overwrite `from` on call signals.
- Rate-limit auth, messages, friend requests, typing, uploads.
- Sanitize nothing into HTML — the client never uses `innerHTML`, but other clients (emails, push) might.
- Serve uploads from a separate domain/CDN with `Content-Disposition` for non-images.
- Use HTTPS/WSS in production (browsers require a secure context for mic/camera).

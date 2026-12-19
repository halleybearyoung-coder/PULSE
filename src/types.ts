// Domain model shared by the client, the mock backend and (via docs/API.md) your real server.
// Every timestamp is a Unix epoch in milliseconds.

export type ID = string;

export type Presence = 'online' | 'idle' | 'dnd' | 'offline';
/** What the user picked in the status menu. `invisible` shows as `offline` to everyone else. */
export type StatusSetting = 'online' | 'idle' | 'dnd' | 'invisible';
/** Premium ("Surge") tier. */
export type PremiumTier = 'none' | 'basic' | 'full';
/** What a developer code gives: a Surge plan, or Lila Bringhurst (see lib/lila.ts). */
export type CodeTier = Exclude<PremiumTier, 'none'> | 'lila';
export type Badge = 'premium' | 'early' | 'staff' | 'bot' | 'owner' | 'verified';

/** Public profile: what other people can see. */
export interface User {
  id: ID;
  /** Unique, lowercase handle: 2–32 chars of a-z 0-9 _ . */
  username: string;
  displayName: string;
  avatarUrl: string | null;
  /** Surge (full) perk. */
  bannerUrl: string | null;
  accentColor: string;
  /** Surge (full) perk: two-colour profile gradient. */
  themeColors: [string, string] | null;
  bio: string;
  pronouns: string;
  presence: Presence;
  customStatus: string;
  premium: PremiumTier;
  premiumSince: number | null;
  /** Lila Bringhurst since (from a developer code), or missing / null. */
  lilaSince?: number | null;
  badges: Badge[];
  bot: boolean;
  createdAt: number;
}

/** The signed-in user: public profile plus private fields. */
export interface Me extends User {
  email: string;
  status: StatusSetting;
  /** False until the user has picked a username after their first Google sign-in. */
  onboarded: boolean;
  /** App developer (Firebase: has an admins/{uid} doc). Unlocks the developer panel. */
  admin?: boolean;
  /** Signed in with Google but hasn't chosen a password yet (Firebase). */
  needsPassword?: boolean;
}

export type ChannelType = 'text' | 'voice' | 'dm' | 'group';

export interface Channel {
  id: ID;
  type: ChannelType;
  /** null for DMs / group DMs. */
  serverId: ID | null;
  name: string;
  topic: string;
  position: number;
  /** For DMs and group DMs: every participant, including you. Empty for server channels. */
  recipientIds: ID[];
  lastMessageAt: number;
}

export interface Server {
  id: ID;
  name: string;
  iconUrl: string | null;
  ownerId: ID;
  memberIds: ID[];
  createdAt: number;
  /** Private chat: only joinable with a code the owner generated for specific people. */
  private?: boolean;
  /** People the owner banned: they can't rejoin, even with an invite. */
  bannedIds?: ID[];
}

/** A Surge code made with the developer panel's generator. */
export interface AccessCode {
  code: string;
  tier: CodeTier;
  expiresAt: number;
  /** Empty = anyone with the code. */
  allowedUids: ID[];
  createdBy: ID;
  createdAt: number;
  usedBy: ID | null;
  usedAt: number | null;
  revoked: boolean;
}

/** A join code for a private chat. */
export interface ChatInvite {
  code: string;
  serverId: ID;
  expiresAt: number | null;
  allowedUids: ID[];
  createdAt: number;
}

export interface Attachment {
  id: ID;
  url: string;
  name: string;
  size: number;
  contentType: string;
  width?: number;
  height?: number;
}

export interface Reaction {
  emoji: string;
  userIds: ID[];
}

export type MessageKind = 'default' | 'system' | 'call';

export interface Message {
  id: ID;
  channelId: ID;
  authorId: ID;
  content: string;
  kind: MessageKind;
  createdAt: number;
  editedAt: number | null;
  replyToId: ID | null;
  attachments: Attachment[];
  reactions: Reaction[];
  /** Client-generated id echoed back so optimistic messages can be matched. */
  nonce?: string;
  /** A bot reply that used Google Search: its sources and Google's search suggestions. */
  search?: SearchInfo;
}

export interface SearchInfo {
  sources: { title: string; uri: string }[];
  /** Google Search Suggestions (HTML from Google). Must be shown with grounded answers. */
  html?: string;
}

export type RelationshipType = 'friend' | 'incoming' | 'outgoing' | 'blocked';

export interface Relationship {
  /** The *other* user. */
  userId: ID;
  type: RelationshipType;
  since: number;
}

export interface VoiceState {
  userId: ID;
  /** Voice channel id, or DM / group DM channel id for private calls. */
  channelId: ID;
  serverId: ID | null;
  muted: boolean;
  deafened: boolean;
  video: boolean;
  screen: boolean;
  joinedAt: number;
}

export type VoiceStateInput = Pick<VoiceState, 'muted' | 'deafened' | 'video' | 'screen'> & {
  channelId: ID | null;
};

/** WebRTC signalling, relayed by the server between two users. */
export type CallSignal =
  | { type: 'offer' | 'answer'; from: ID; to: ID; channelId: ID; sdp: string }
  | { type: 'ice'; from: ID; to: ID; channelId: ID; candidate: RTCIceCandidateInit }
  | { type: 'decline'; from: ID; to: ID; channelId: ID };

export interface ReadyPayload {
  me: Me;
  /** Everyone you share a server, DM or relationship with. */
  users: User[];
  servers: Server[];
  /** Channels of all your servers + your DMs. */
  channels: Channel[];
  relationships: Relationship[];
  voiceStates: VoiceState[];
}

/** Server → client realtime events, delivered over the gateway WebSocket as `{ t, d }`. */
export type GatewayEvent =
  | { t: 'READY'; d: ReadyPayload }
  | { t: 'ME_UPDATE'; d: Me }
  | { t: 'USER_UPDATE'; d: User }
  | { t: 'SERVER_CREATE'; d: { server: Server; channels: Channel[]; users: User[] } }
  | { t: 'SERVER_UPDATE'; d: Server }
  | { t: 'SERVER_DELETE'; d: { id: ID } }
  | { t: 'SERVER_MEMBER_ADD'; d: { serverId: ID; user: User } }
  | { t: 'SERVER_MEMBER_REMOVE'; d: { serverId: ID; userId: ID } }
  | { t: 'CHANNEL_CREATE'; d: { channel: Channel; users?: User[] } }
  | { t: 'CHANNEL_UPDATE'; d: Channel }
  | { t: 'CHANNEL_DELETE'; d: { id: ID; serverId: ID | null } }
  | { t: 'MESSAGE_CREATE'; d: Message }
  | { t: 'MESSAGE_UPDATE'; d: Message }
  | { t: 'MESSAGE_DELETE'; d: { id: ID; channelId: ID } }
  | { t: 'TYPING_START'; d: { channelId: ID; userId: ID } }
  | { t: 'RELATIONSHIP_UPDATE'; d: { relationship: Relationship; user: User } }
  | { t: 'RELATIONSHIP_REMOVE'; d: { userId: ID } }
  | { t: 'VOICE_STATE_UPDATE'; d: { userId: ID; state: VoiceState | null } }
  | { t: 'CALL_RING'; d: { channelId: ID; callerId: ID } }
  | { t: 'CALL_SIGNAL'; d: CallSignal }
  /** You read this DM up to `at` on another device. */
  | { t: 'READ_STATE'; d: { channelId: ID; at: number } };

export interface ProfilePatch {
  username?: string;
  displayName?: string;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  accentColor?: string;
  themeColors?: [string, string] | null;
  bio?: string;
  pronouns?: string;
  customStatus?: string;
  status?: StatusSetting;
  onboarded?: boolean;
}

export interface PremiumPlan {
  tier: Exclude<PremiumTier, 'none'>;
  name: string;
  priceLabel: string;
  perks: string[];
}

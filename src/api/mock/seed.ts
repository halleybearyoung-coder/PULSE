import type { Channel, ID, Me, Message, Relationship, Server, VoiceState } from '../../types';

export type UserRecord = Me & {
  /** Seeded account driven by the mock (auto-replies, can't take calls). */
  demo?: boolean;
  googleSub?: string;
};

export interface MockDB {
  version: 1;
  users: Record<ID, UserRecord>;
  servers: Record<ID, Server>;
  channels: Record<ID, Channel>;
  messages: Record<ID, Message[]>;
  /** owner → other user → relationship (from the owner's point of view) */
  relationships: Record<ID, Record<ID, Relationship>>;
  voice: Record<ID, VoiceState>;
  invites: Record<string, ID>;
  /** userId → last heartbeat */
  online: Record<ID, number>;
}

const DAY = 86_400_000;

function user(p: Partial<UserRecord> & Pick<UserRecord, 'id' | 'username' | 'displayName'>, now: number): UserRecord {
  return {
    avatarUrl: null,
    bannerUrl: null,
    accentColor: '#3a3d47',
    themeColors: null,
    bio: '',
    pronouns: '',
    presence: 'online',
    customStatus: '',
    premium: 'none',
    premiumSince: null,
    badges: [],
    bot: false,
    createdAt: now - 400 * DAY,
    email: `${p.username}@demo.pulse.local`,
    status: 'online',
    onboarded: true,
    demo: true,
    ...p,
  };
}

function channel(p: Partial<Channel> & Pick<Channel, 'id' | 'type' | 'name'>): Channel {
  return { serverId: null, topic: '', position: 0, recipientIds: [], lastMessageAt: 0, ...p };
}

let seq = 0;
function msg(channelId: ID, authorId: ID, createdAt: number, content: string, extra: Partial<Message> = {}): Message {
  return {
    id: `m_seed_${++seq}`,
    channelId,
    authorId,
    content,
    kind: 'default',
    createdAt,
    editedAt: null,
    replyToId: null,
    attachments: [],
    reactions: [],
    ...extra,
  };
}

export const SEED = {
  bot: 'u_pulsebot',
  hq: 's_pulse_hq',
  hqGeneral: 'c_hq_general',
  hqWelcome: 'c_hq_welcome',
  friends: ['u_nova', 'u_kai'],
  incomingFrom: 'u_juniper',
};

export function createSeed(): MockDB {
  const now = Date.now();
  seq = 0;

  const users: UserRecord[] = [
    user(
      {
        id: 'u_pulsebot',
        username: 'pulse',
        displayName: 'Pulse Bot',
        bot: true,
        badges: ['bot'],
        accentColor: '#ff4d6d',
        bio: 'I welcome new people and keep the lights on. Beep.',
        createdAt: now - 900 * DAY,
      },
      now,
    ),
    user(
      {
        id: 'u_nova',
        username: 'nova',
        displayName: 'Nova',
        pronouns: 'she/her',
        bio: 'synthwave enjoyer 🌆 building tiny games at 3am',
        customStatus: 'shipping pixels',
        premium: 'full',
        premiumSince: now - 200 * DAY,
        badges: ['premium', 'early'],
        accentColor: '#a259ff',
        themeColors: ['#ff4d6d', '#5b2bd6'],
      },
      now,
    ),
    user({ id: 'u_kai', username: 'kai', displayName: 'Kai', pronouns: 'he/him', bio: 'coffee → code → repeat', status: 'idle', accentColor: '#4dc3ff' }, now),
    user(
      {
        id: 'u_juniper',
        username: 'juniper',
        displayName: 'Juniper',
        pronouns: 'they/them',
        bio: 'plant parent 🌿 ux writer',
        status: 'dnd',
        customStatus: 'heads down',
        accentColor: '#2fd27a',
      },
      now,
    ),
    user({ id: 'u_mika', username: 'mika', displayName: 'Mika', premium: 'basic', premiumSince: now - 30 * DAY, badges: ['premium'], bio: 'professional lurker', accentColor: '#f6b73c' }, now),
    user({ id: 'u_rio', username: 'rio.wav', displayName: 'Rio', bio: 'making beats nobody asked for 🎧', status: 'invisible', accentColor: '#e45bd0' }, now),
  ];

  const servers: Server[] = [
    { id: SEED.hq, name: 'Pulse HQ', iconUrl: null, ownerId: 'u_pulsebot', memberIds: users.map((u) => u.id), createdAt: now - 300 * DAY },
    { id: 's_pixel', name: 'Pixel Pals', iconUrl: null, ownerId: 'u_nova', memberIds: ['u_nova', 'u_kai', 'u_mika'], createdAt: now - 120 * DAY },
  ];

  const channels: Channel[] = [
    channel({ id: SEED.hqWelcome, type: 'text', serverId: SEED.hq, name: 'welcome', topic: 'Start here 👋', position: 0 }),
    channel({ id: SEED.hqGeneral, type: 'text', serverId: SEED.hq, name: 'general', topic: 'Talk about anything', position: 1 }),
    channel({ id: 'c_hq_memes', type: 'text', serverId: SEED.hq, name: 'memes', topic: 'Quality not guaranteed', position: 2 }),
    channel({ id: 'c_hq_showcase', type: 'text', serverId: SEED.hq, name: 'showcase', topic: "Show off what you're building", position: 3 }),
    channel({ id: 'c_hq_lounge', type: 'voice', serverId: SEED.hq, name: 'Lounge', position: 4 }),
    channel({ id: 'c_hq_gaming', type: 'voice', serverId: SEED.hq, name: 'Gaming', position: 5 }),
    channel({ id: 'c_px_general', type: 'text', serverId: 's_pixel', name: 'general', topic: 'pixels and pals', position: 0 }),
    channel({ id: 'c_px_art', type: 'text', serverId: 's_pixel', name: 'art-dump', position: 1 }),
    channel({ id: 'c_px_studio', type: 'voice', serverId: 's_pixel', name: 'Studio', position: 2 }),
  ];

  const h = (hoursAgo: number) => now - hoursAgo * 3_600_000;
  const messages: Message[] = [
    msg(
      SEED.hqWelcome,
      'u_pulsebot',
      h(30),
      "**Welcome to Pulse!** 🎉\nThis is the demo backend: it runs entirely in your browser and saves to localStorage, so you can build the app before your server exists.",
    ),
    msg(
      SEED.hqWelcome,
      'u_pulsebot',
      h(29.9),
      "Things to try:\n• Open a **new tab**, sign in as a different account, and chat *or call* between the two tabs\n• Join another server with the invite code `pixelpals`\n• Open **Settings → Surge** for profile perks\n• Hop into the 🔊 **Lounge** voice channel\n• Format text with **bold**, *italics*, `code`, ~~strike~~ and ||spoilers||",
    ),
    msg(SEED.hqGeneral, 'u_kai', h(6), 'morning everyone ☕'),
    msg(SEED.hqGeneral, 'u_nova', h(5.9), 'it is 2pm kai', { reactions: [{ emoji: '😂', userIds: ['u_juniper', 'u_mika'] }] }),
    msg(SEED.hqGeneral, 'u_kai', h(5.85), 'time is a construct'),
    msg(SEED.hqGeneral, 'u_juniper', h(3), 'anyone tried the new voice channels? the screen share is really smooth'),
    msg(SEED.hqGeneral, 'u_mika', h(2.5), 'yeah we did a movie night in Lounge yesterday', { reactions: [{ emoji: '🍿', userIds: ['u_nova'] }] }),
    msg(SEED.hqGeneral, 'u_nova', h(0.4), "ok who's shipping something this weekend 👀", { reactions: [{ emoji: '🚀', userIds: ['u_kai', 'u_mika', 'u_juniper'] }] }),
    msg('c_hq_memes', 'u_kai', h(12), 'me: i will refactor this later\nalso me, 3 years later: `// TODO: refactor`', {
      reactions: [{ emoji: '💀', userIds: ['u_nova', 'u_mika', 'u_juniper'] }],
    }),
    msg('c_hq_showcase', 'u_nova', h(20), 'made a tiny synthwave racing game this weekend. 4 tracks, 1 car, infinite vibes 🏎️'),
    msg('c_px_general', 'u_nova', h(8), 'welcome to the pals 🎨 post your art in #art-dump'),
    msg('c_px_general', 'u_mika', h(7), 'hi hi'),
  ];
  // Reply example
  const replyTarget = messages.find((m) => m.content === 'it is 2pm kai')!;
  messages.find((m) => m.content === 'time is a construct')!.replyToId = replyTarget.id;

  const db: MockDB = {
    version: 1,
    users: Object.fromEntries(users.map((u) => [u.id, u])),
    servers: Object.fromEntries(servers.map((s) => [s.id, s])),
    channels: Object.fromEntries(channels.map((c) => [c.id, c])),
    messages: {},
    relationships: {},
    voice: {},
    invites: { pulsehq: SEED.hq, pixelpals: 's_pixel' },
    online: {},
  };
  for (const m of messages) {
    (db.messages[m.channelId] ??= []).push(m);
    db.channels[m.channelId].lastMessageAt = Math.max(db.channels[m.channelId].lastMessageAt, m.createdAt);
  }
  return db;
}

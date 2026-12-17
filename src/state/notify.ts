/** Decides which live events become desktop notifications (and pings), and keeps the tab title's unread count. */
import { getNotifyPrefs, preview, showNotification, type ShowOptions } from '../lib/notifications';
import { BOT_CHANNELS, pulseUser } from '../lib/pulseBot';
import { ping } from '../lib/sounds';
import type { GatewayEvent, Relationship } from '../types';
import { goHome, selectChannel } from './actions';
import { get, mentionsMe, useStore, type State } from './store';

const startedAt = Date.now();
let lastPing = 0;

/** You're looking at this chat right now, so no need to tell you about it. */
function looking(channelId: string): boolean {
  return get().route.channelId === channelId && document.visibilityState === 'visible' && document.hasFocus();
}

function allowed(): boolean {
  return getNotifyPrefs().enabled && get().me?.status !== 'dnd';
}

function alert(o: ShowOptions) {
  if (getNotifyPrefs().sound && Date.now() - lastPing > 1500) {
    lastPing = Date.now();
    ping();
  }
  showNotification(o);
}

/** Call after each event is applied. `before` is your relationship with that person before a RELATIONSHIP_UPDATE. */
export function notifyForEvent(e: GatewayEvent, before?: Relationship) {
  const s = get();
  const me = s.me;
  if (!me || !allowed()) return;
  const p = getNotifyPrefs();

  switch (e.t) {
    case 'MESSAGE_CREATE': {
      const m = e.d;
      if (m.authorId === me.id || m.id.startsWith('local-') || m.kind !== 'default') return;
      if (m.createdAt < startedAt - 5000 || Date.now() - m.createdAt > 120_000) return; // only fresh messages
      if (looking(m.channelId) || s.relationships[m.authorId]?.type === 'blocked') return;
      const ch = s.channels[m.channelId];
      if (!ch) return;
      const isDM = ch.serverId === null;
      if (isDM ? !p.dms : !(p.allServer || (p.mentions && mentionsMe(m.content, me)))) return;
      const author = s.users[m.authorId];
      const name = author?.displayName ?? 'Someone';
      const server = ch.serverId ? s.servers[ch.serverId] : null;
      const files = m.attachments.length;
      alert({
        title: isDM ? name : `${name} in #${ch.name} (${server?.name ?? 'a server'})`,
        body: m.content ? preview(m.content) : files ? `sent ${files === 1 ? 'a file' : `${files} files`}` : '',
        icon: author?.avatarUrl,
        tag: `chat-${ch.id}`,
        channelId: ch.id,
        onClick: () => selectChannel(ch.id),
      });
      return;
    }
    case 'RELATIONSHIP_UPDATE': {
      if (!p.friendRequests) return;
      const u = e.d.user;
      const now = e.d.relationship.type;
      if (now === 'incoming' && before?.type !== 'incoming') {
        alert({ title: 'New friend request', body: `${u.displayName} (@${u.username}) wants to be friends.`, icon: u.avatarUrl, tag: `friend-${u.id}`, onClick: () => goHome(null) });
      } else if (now === 'friend' && before?.type === 'outgoing') {
        alert({ title: 'Friend request accepted', body: `You and ${u.displayName} are now friends.`, icon: u.avatarUrl, tag: `friend-${u.id}`, onClick: () => goHome(null) });
      }
      return;
    }
    case 'CALL_RING': {
      if (!p.calls || (document.visibilityState === 'visible' && document.hasFocus())) return; // the call screen is already up
      const caller = s.users[e.d.callerId];
      // The ringtone is already playing, so no ping. Stays up until clicked.
      showNotification({
        title: `${caller?.displayName ?? 'Someone'} is calling you`,
        body: 'Click to answer in Pulse.',
        icon: caller?.avatarUrl,
        tag: `call-${e.d.channelId}`,
        channelId: e.d.channelId,
        sticky: true,
      });
      return;
    }
  }
}

/** PULSE or Overview is waiting on an Approve / Deny card. */
export function notifyBotApproval(channelId: string, botName: string, title: string) {
  if (!allowed() || !getNotifyPrefs().pulse || looking(channelId)) return;
  const bot = get().users[BOT_CHANNELS[channelId] ?? ''];
  alert({ title: `${botName} needs your approval`, body: preview(title), icon: bot?.avatarUrl ?? pulseUser.avatarUrl, tag: 'bot-approval', channelId, onClick: () => selectChannel(channelId) });
}

/**
 * Unread DM messages and @mentions as a red number: on the installed app's icon, on the
 * browser tab's icon, and "(3) Pulse" in the tab title.
 */
export function startTitleBadge() {
  const base = document.title.replace(/^\(\d+\+?\)\s*/, '') || 'Pulse';
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  let lastBadge = -1;
  const update = (s: State) => {
    const n = Object.values(s.mentions).reduce((a, b) => a + b, 0);
    const title = n ? `(${n > 99 ? '99+' : n}) ${base}` : base;
    if (document.title !== title) document.title = title;
    if (n === lastBadge) return;
    lastBadge = n;
    if (nav.setAppBadge) void (n ? nav.setAppBadge(n) : nav.clearAppBadge?.())?.catch(() => {});
    void tabIconBadge(n);
  };
  update(get());
  useStore.subscribe(update);
}

let tabIcons: { el: HTMLLinkElement; href: string; type: string }[] | null = null;
let iconImage: Promise<HTMLImageElement | null> | null = null;
/** The newest number asked for, so a slow image load can't paint an older one. */
let wantedTabBadge = 0;

/** The browser tab's icon with a red number in the corner (back to the plain icon at 0). */
async function tabIconBadge(n: number) {
  wantedTabBadge = n;
  tabIcons ??= [...document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]')].map((el) => ({ el, href: el.href, type: el.type }));
  if (!n) {
    for (const t of tabIcons) Object.assign(t.el, { href: t.href, type: t.type });
    return;
  }
  iconImage ??= new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `${import.meta.env.BASE_URL}icons/icon-192.png`;
  });
  const img = await iconImage;
  if (!img || n !== wantedTabBadge) return;
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) return;
  g.drawImage(img, 0, 0, size, size);
  const label = n > 99 ? '99+' : String(n);
  g.font = 'bold 34px system-ui, -apple-system, "Segoe UI", sans-serif';
  const h = 40;
  const w = Math.max(h, g.measureText(label).width + 16);
  const x = size - w;
  g.fillStyle = '#f23f43';
  g.beginPath();
  g.roundRect(x, 0, w, h, h / 2);
  g.fill();
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, x + w / 2, h / 2 + 2);
  const url = c.toDataURL('image/png');
  for (const t of tabIcons) Object.assign(t.el, { href: url, type: 'image/png' });
}

import { Compass, Plus } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { cls } from '../lib/format';
import { goHome, openDiscover, openModal, selectServer, showList } from '../state/actions';
import { channelLabel, dmPartner, useStore } from '../state/store';
import { Avatar, ServerIcon } from './ui';

function RailItem({
  children,
  active,
  unread,
  badge,
  tip,
  onClick,
  className,
}: {
  children: ReactNode;
  active?: boolean;
  unread?: boolean;
  badge?: number;
  tip: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <div className={cls('rail-item', active && 'active', unread && 'unread', className)}>
      <span className="rail-pill" />
      <button className="rail-btn" onClick={onClick} data-tip={tip} data-tip-side="right" aria-label={tip}>
        {children}
      </button>
      {!!badge && <span className="rail-badge">{badge > 99 ? '99+' : badge}</span>}
    </div>
  );
}

export function PulseLogo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <path d="M6 34h13l6-14 9 26 7-17 4 6h13" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ServerRail() {
  const servers = useStore((s) => s.servers);
  const channels = useStore((s) => s.channels);
  const users = useStore((s) => s.users);
  const route = useStore((s) => s.route);
  const discover = useStore((s) => s.view === 'discover');
  const unread = useStore((s) => s.unread);
  const mentions = useStore((s) => s.mentions);
  const me = useStore((s) => s.me)!;
  const incoming = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'incoming').length);

  const { unreadDMs, serverUnread, serverMentions } = useMemo(() => {
    const unreadDMs = Object.values(channels)
      .filter((c) => c.serverId === null && (mentions[c.id] ?? 0) > 0)
      .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
    const serverUnread: Record<string, boolean> = {};
    const serverMentions: Record<string, number> = {};
    for (const c of Object.values(channels)) {
      if (!c.serverId) continue;
      if (unread[c.id]) serverUnread[c.serverId] = true;
      if (mentions[c.id]) serverMentions[c.serverId] = (serverMentions[c.serverId] ?? 0) + mentions[c.id];
    }
    return { unreadDMs, serverUnread, serverMentions };
  }, [channels, unread, mentions]);

  return (
    <nav className="rail" aria-label="Servers">
      <RailItem
        active={route.serverId === '@me' && !discover}
        tip="Direct Messages"
        onClick={() => {
          goHome(route.serverId === '@me' ? route.channelId : null);
          showList();
        }}
        className="rail-home"
        badge={incoming}
      >
        <PulseLogo />
      </RailItem>
      {unreadDMs.map((dm) => {
        const partner = users[dmPartner(dm, me.id) ?? ''];
        if (!partner) return null;
        return (
          <RailItem key={dm.id} tip={channelLabel(dm, users, me.id)} onClick={() => goHome(dm.id)} badge={mentions[dm.id]}>
            <Avatar user={partner} size={48} />
          </RailItem>
        );
      })}
      <div className="rail-sep" />
      {Object.values(servers).map((s) => (
        <RailItem
          key={s.id}
          tip={s.name}
          active={route.serverId === s.id && !discover}
          unread={serverUnread[s.id]}
          badge={serverMentions[s.id]}
          onClick={() => {
            selectServer(s.id);
            showList();
          }}
        >
          <ServerIcon server={s} />
        </RailItem>
      ))}
      <RailItem tip="Add a Server" onClick={() => openModal({ kind: 'addServer' })} className="rail-action">
        <Plus size={24} />
      </RailItem>
      <RailItem tip="Discover" active={discover} onClick={openDiscover} className="rail-action">
        <Compass size={22} />
      </RailItem>
    </nav>
  );
}

import { AtSign, Ban, Hash, Phone, Upload, UserMinus, UserPlus, Users, Video } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { backend } from '../api/backend';
import { useCall } from '../calls/CallManager';
import { formatDay, sameDay } from '../lib/format';
import { loadMessages, loadOlder, markRead, openModal, run, showProfile, startCall } from '../state/actions';
import { channelLabel, dmPartner, persistUiPrefs, set, useStore, type UIMessage } from '../state/store';
import type { ID } from '../types';
import { CallStage } from './CallStage';
import { Composer } from './Composer';
import { MemberList } from './MemberList';
import { MessageItem, useMdContext } from './MessageItem';
import { ProfileBody } from './ProfileCard';
import { Avatar, IconButton, MobileBack, Spinner, VerifiedMark } from './ui';

export function ChatView({ channelId }: { channelId: ID }) {
  const ch = useStore((s) => s.channels[channelId]);
  const me = useStore((s) => s.me)!;
  const users = useStore((s) => s.users);
  const showMembers = useStore((s) => s.showMembers);
  const voice = useStore((s) => s.voice);
  const call = useCall();
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);

  useEffect(() => {
    void loadMessages(channelId);
    const onVis = () => document.visibilityState === 'visible' && markRead(channelId);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [channelId]);

  if (!ch) return <EmptyMain title="This channel doesn't exist anymore" />;

  const isDM = ch.serverId === null;
  const partner = isDM ? users[dmPartner(ch, me.id) ?? ''] : undefined;
  const callHere = Object.values(voice).some((v) => v.channelId === channelId) || call.channelId === channelId;

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length) window.dispatchEvent(new CustomEvent('pulse:files', { detail: { channelId, files } }));
  };

  return (
    <div
      className="chat"
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        dragDepth.current++;
        setDragging(true);
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <header className="main-header">
        <MobileBack />
        {isDM && partner ? (
          <>
            <Avatar user={partner} size={26} presence />
            <h1 className="truncate" role="button" onClick={(e) => showProfile(partner.id, { x: e.clientX, y: e.clientY + 16 })}>
              {partner.displayName}
            </h1>
            <VerifiedMark user={partner} size={18} />
            {partner.bot && <span className="tag">BOT</span>}
          </>
        ) : (
          <>
            <Hash size={22} className="muted" />
            <h1 className="truncate">{ch.name}</h1>
            {ch.topic && (
              <>
                <span className="header-sep" />
                <span className="topic truncate">{ch.topic}</span>
              </>
            )}
          </>
        )}
        <div className="header-actions">
          {isDM && partner && !partner.bot && (
            <>
              <IconButton label="Start Voice Call" onClick={() => void startCall(channelId, false)} disabled={call.channelId === channelId}>
                <Phone size={20} />
              </IconButton>
              <IconButton label="Start Video Call" onClick={() => void startCall(channelId, true)} disabled={call.channelId === channelId}>
                <Video size={20} />
              </IconButton>
            </>
          )}
          <IconButton
            label={isDM ? (showMembers ? 'Hide User Profile' : 'Show User Profile') : showMembers ? 'Hide Member List' : 'Show Member List'}
            active={showMembers}
            onClick={() => {
              set({ showMembers: !showMembers });
              persistUiPrefs();
            }}
          >
            {isDM ? <AtSign size={20} /> : <Users size={20} />}
          </IconButton>
        </div>
      </header>
      {isDM && callHere && <CallStage channelId={channelId} variant="dm" />}
      <div className="chat-body">
        <div className="chat-col">
          <MessageList channelId={channelId} />
          <Composer channelId={channelId} />
        </div>
        {showMembers && !isDM && ch.serverId && <MemberList serverId={ch.serverId} />}
        {showMembers && isDM && partner && (
          <aside className="dm-profile">
            <ProfileBody user={partner} variant="panel" />
          </aside>
        )}
      </div>
      {dragging && (
        <div className="drop-overlay">
          <div>
            <Upload size={40} />
            <h3>Upload to {isDM ? `@${channelLabel(ch, users, me.id)}` : `#${ch.name}`}</h3>
            <p>Drop files to attach them to your next message.</p>
          </div>
        </div>
      )}
    </div>
  );
}

function MessageList({ channelId }: { channelId: ID }) {
  const messages = useStore((s) => s.messages[channelId]);
  const done = useStore((s) => s.historyDone[channelId]);
  const ch = useStore((s) => s.channels[channelId]);
  const me = useStore((s) => s.me)!;
  const server = useStore((s) => (ch?.serverId ? s.servers[ch.serverId] : undefined));
  const md = useMdContext();
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const restore = useRef<{ height: number; top: number } | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  useLayoutEffect(() => {
    stick.current = true;
  }, [channelId]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    // Something you just sent: always bring it into view.
    const last = messages?.[messages.length - 1];
    if (last?.authorId === me.id && last.pending) stick.current = true;
    if (restore.current) {
      el.scrollTop = el.scrollHeight - restore.current.height + restore.current.top;
      restore.current = null;
    } else if (stick.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, channelId]);

  // Keep pinned to the bottom when images load / content grows.
  useEffect(() => {
    const el = scroller.current;
    const content = inner.current;
    if (!el || !content) return;
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(content);
    return () => ro.disconnect();
  }, []);

  const onScroll = async () => {
    const el = scroller.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    if (stick.current) markRead(channelId);
    if (el.scrollTop < 200 && !done && messages && !loadingOlder) {
      setLoadingOlder(true);
      restore.current = { height: el.scrollHeight, top: el.scrollTop };
      const loaded = await loadOlder(channelId);
      if (!loaded) restore.current = null;
      setLoadingOlder(false);
    }
  };

  const items = useMemo(() => {
    if (!messages) return null;
    const out: ReactNode[] = [];
    let prev: UIMessage | undefined;
    for (const m of messages) {
      const newDay = !prev || !sameDay(prev.createdAt, m.createdAt);
      if (newDay)
        out.push(
          <div key={`day-${m.id}`} className="day-divider">
            <span>{formatDay(m.createdAt)}</span>
          </div>,
        );
      const grouped =
        !!prev &&
        !newDay &&
        prev.authorId === m.authorId &&
        prev.kind === 'default' &&
        m.kind === 'default' &&
        !m.replyToId &&
        m.createdAt - prev.createdAt < 7 * 60_000;
      out.push(
        <MessageItem
          key={m.nonce ?? m.id}
          message={m}
          grouped={grouped}
          canModerate={!!server && server.ownerId === me.id}
          serverId={server?.id}
          md={md}
        />,
      );
      prev = m;
    }
    return out;
  }, [messages, server, me.id, md]);

  if (!ch) return null;

  return (
    <div className="messages" ref={scroller} onScroll={onScroll}>
      <div className="messages-inner" ref={inner}>
        {done ? <ChannelIntro channelId={channelId} /> : messages ? <div className="loading-older">{loadingOlder && <Spinner />}</div> : null}
        {items ?? <MessageSkeleton />}
      </div>
    </div>
  );
}

function MessageSkeleton() {
  return (
    <div className="skeleton-list">
      {[0.6, 0.9, 0.4, 0.75, 0.5].map((w, i) => (
        <div key={i} className="skeleton-msg">
          <div className="sk-avatar" />
          <div className="sk-lines">
            <div className="sk-line" style={{ width: `${20 + i * 5}%` }} />
            <div className="sk-line" style={{ width: `${w * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function ChannelIntro({ channelId }: { channelId: ID }) {
  const ch = useStore((s) => s.channels[channelId]);
  const me = useStore((s) => s.me)!;
  const users = useStore((s) => s.users);
  const rel = useStore((s) => (ch ? s.relationships[dmPartner(ch, me.id) ?? ''] : undefined));
  if (!ch) return null;
  if (ch.serverId === null) {
    const partner = users[dmPartner(ch, me.id) ?? ''];
    if (!partner) return null;
    return (
      <div className="channel-intro">
        <Avatar user={partner} size={80} />
        <h2>
          {partner.displayName} <VerifiedMark user={partner} size={22} />
        </h2>
        <h4>{partner.username}</h4>
        <p>
          This is the beginning of your direct message history with <b>{partner.displayName}</b>.
        </p>
        {!partner.bot && (
          <div className="row gap">
            {!rel && (
              <button className="btn primary small" onClick={() => run(() => backend.sendFriendRequest(partner.username), 'Friend request sent')}>
                <UserPlus size={14} /> Add Friend
              </button>
            )}
            {rel?.type === 'friend' && (
              <button className="btn secondary small" onClick={() => run(() => backend.removeRelationship(partner.id))}>
                <UserMinus size={14} /> Remove Friend
              </button>
            )}
            {rel?.type !== 'blocked' && (
              <button className="btn secondary small" onClick={() => run(() => backend.blockUser(partner.id), 'Blocked')}>
                <Ban size={14} /> Block
              </button>
            )}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="channel-intro">
      <div className="intro-icon">
        <Hash size={44} />
      </div>
      <h2>Welcome to #{ch.name}!</h2>
      <p>This is the start of the #{ch.name} channel.{ch.topic && <> {ch.topic}</>}</p>
      {!useStore.getState().servers[ch.serverId!]?.private && (
        <button className="link" onClick={() => openModal({ kind: 'invite', serverId: ch.serverId! })}>
          Invite your friends
        </button>
      )}
    </div>
  );
}

export function EmptyMain({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  return (
    <div className="empty-main">
      <MobileBack floating />
      <div className="empty-art">
        <Hash size={56} />
      </div>
      <h2>{title}</h2>
      {body && <p>{body}</p>}
      {children && <Fragment>{children}</Fragment>}
    </div>
  );
}


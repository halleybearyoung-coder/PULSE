import { Check, MessageSquare, MoreVertical, Phone, Users, X, Ban, UserMinus } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { backend } from '../api/backend';
import { ApiError } from '../api/errors';
import { cls } from '../lib/format';
import { callUser, confirmAction, openDM, run, selectChannel, showProfile } from '../state/actions';
import { useStore } from '../state/store';
import type { Relationship, User } from '../types';
import { Avatar, IconButton, MobileBack, Menu, presenceLabel } from './ui';

type Tab = 'online' | 'all' | 'pending' | 'blocked' | 'add';

export function FriendsView() {
  const relationships = useStore((s) => s.relationships);
  const users = useStore((s) => s.users);
  const [tab, setTab] = useState<Tab>('online');
  const [filter, setFilter] = useState('');

  const rows = useMemo(() => {
    const all = Object.values(relationships)
      .map((r) => ({ r, u: users[r.userId] }))
      .filter((x): x is { r: Relationship; u: User } => !!x.u)
      .sort((a, b) => a.u.displayName.localeCompare(b.u.displayName));
    const q = filter.trim().toLowerCase();
    const matches = (u: User) => !q || u.displayName.toLowerCase().includes(q) || u.username.includes(q);
    switch (tab) {
      case 'online':
        return all.filter((x) => x.r.type === 'friend' && x.u.presence !== 'offline' && matches(x.u));
      case 'all':
        return all.filter((x) => x.r.type === 'friend' && matches(x.u));
      case 'pending':
        return all.filter((x) => (x.r.type === 'incoming' || x.r.type === 'outgoing') && matches(x.u));
      case 'blocked':
        return all.filter((x) => x.r.type === 'blocked' && matches(x.u));
      default:
        return [];
    }
  }, [relationships, users, tab, filter]);

  const pendingCount = Object.values(relationships).filter((r) => r.type === 'incoming').length;
  const tabs: { id: Tab; label: string }[] = [
    { id: 'online', label: 'Online' },
    { id: 'all', label: 'All' },
    { id: 'pending', label: 'Pending' },
    { id: 'blocked', label: 'Blocked' },
  ];
  const heading = { online: 'Online', all: 'All friends', pending: 'Pending', blocked: 'Blocked', add: '' }[tab];

  return (
    <div className="friends">
      <header className="main-header">
        <MobileBack />
        <Users size={22} className="muted" />
        <h1>Friends</h1>
        <span className="header-sep" />
        <nav className="tabs">
          {tabs.map((t) => (
            <button key={t.id} className={cls('tab', tab === t.id && 'active')} onClick={() => setTab(t.id)}>
              {t.label}
              {t.id === 'pending' && pendingCount > 0 && <span className="count-badge">{pendingCount}</span>}
            </button>
          ))}
          <button className={cls('tab add-friend-tab', tab === 'add' && 'active')} onClick={() => setTab('add')}>
            Add Friend
          </button>
        </nav>
      </header>
      <div className="friends-body">
        <div className="friends-main">
          {tab === 'add' ? (
            <AddFriend />
          ) : (
            <>
              <input className="input search" placeholder="Search" value={filter} onChange={(e) => setFilter(e.target.value)} />
              <h5 className="list-heading">
                {heading} — {rows.length}
              </h5>
              {rows.length === 0 ? (
                <div className="friends-empty">
                  <div className="empty-art">
                    <Users size={48} />
                  </div>
                  <p>
                    {tab === 'online'
                      ? "No one's around to play with your heart right now."
                      : tab === 'pending'
                        ? 'There are no pending friend requests right now.'
                        : tab === 'blocked'
                          ? "You haven't blocked anyone."
                          : 'No friends yet — add someone by their username.'}
                  </p>
                  {tab !== 'blocked' && (
                    <button className="btn primary" onClick={() => setTab('add')}>
                      Add Friend
                    </button>
                  )}
                </div>
              ) : (
                rows.map(({ r, u }) => <FriendRow key={u.id} rel={r} user={u} />)
              )}
            </>
          )}
        </div>
        <ActiveNow />
      </div>
    </div>
  );
}

function FriendRow({ rel, user }: { rel: Relationship; user: User }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const sub =
    rel.type === 'incoming'
      ? 'Incoming Friend Request'
      : rel.type === 'outgoing'
        ? 'Outgoing Friend Request'
        : rel.type === 'blocked'
          ? 'Blocked'
          : user.customStatus || presenceLabel(user.presence);
  return (
    <div className="friend-row" onClick={() => rel.type === 'friend' && void openDM(user.id)} role="button">
      <Avatar user={user} size={36} presence={rel.type !== 'blocked'} onClick={(e) => (e.stopPropagation(), showProfile(user.id, { x: e.clientX, y: e.clientY }))} />
      <div className="friend-text">
        <span>
          <b>{user.displayName}</b> <small className="handle">{user.username}</small>
        </span>
        <small>{sub}</small>
      </div>
      <div className="friend-actions" onClick={(e) => e.stopPropagation()}>
        {rel.type === 'friend' && (
          <>
            <IconButton label="Message" onClick={() => void openDM(user.id)} className="round">
              <MessageSquare size={18} />
            </IconButton>
            <IconButton label="Start Voice Call" onClick={() => void callUser(user.id, false)} className="round">
              <Phone size={18} />
            </IconButton>
            <IconButton
              label="More"
              className="round"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setMenu({ x: r.right, y: r.bottom + 4 });
              }}
            >
              <MoreVertical size={18} />
            </IconButton>
          </>
        )}
        {rel.type === 'incoming' && (
          <>
            <IconButton label="Accept" className="round accept" onClick={() => run(() => backend.acceptFriend(user.id))}>
              <Check size={18} />
            </IconButton>
            <IconButton label="Ignore" className="round decline" onClick={() => run(() => backend.removeRelationship(user.id))}>
              <X size={18} />
            </IconButton>
          </>
        )}
        {rel.type === 'outgoing' && (
          <IconButton label="Cancel" className="round decline" onClick={() => run(() => backend.removeRelationship(user.id))}>
            <X size={18} />
          </IconButton>
        )}
        {rel.type === 'blocked' && (
          <IconButton label="Unblock" className="round" onClick={() => run(() => backend.removeRelationship(user.id), 'Unblocked')}>
            <UserMinus size={18} />
          </IconButton>
        )}
      </div>
      {menu && (
        <Menu
          x={menu.x}
          y={menu.y}
          align="end"
          onClose={() => setMenu(null)}
          items={[
            { label: 'Start Video Call', onClick: () => void callUser(user.id, true) },
            'sep',
            {
              label: 'Remove Friend',
              icon: <UserMinus size={16} />,
              danger: true,
              onClick: () =>
                confirmAction({
                  title: `Remove '${user.displayName}'`,
                  body: `Are you sure you want to remove ${user.displayName} from your friends?`,
                  confirmLabel: 'Remove Friend',
                  danger: true,
                  onConfirm: () => run(() => backend.removeRelationship(user.id)),
                }),
            },
            {
              label: 'Block',
              icon: <Ban size={16} />,
              danger: true,
              onClick: () =>
                confirmAction({
                  title: `Block '${user.displayName}'?`,
                  body: "They won't be able to message you and will be removed from your friends.",
                  confirmLabel: 'Block',
                  danger: true,
                  onConfirm: () => run(() => backend.blockUser(user.id), 'Blocked'),
                }),
            },
          ]}
        />
      )}
    </div>
  );
}

function AddFriend() {
  const [name, setName] = useState('');
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await backend.sendFriendRequest(name);
      setState({ ok: true, text: `Success! Your friend request to ${name.trim()} was sent.` });
      setName('');
    } catch (err) {
      setState({ ok: false, text: err instanceof ApiError || err instanceof Error ? err.message : 'Something went wrong' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="add-friend">
      <h2>Add Friend</h2>
      <p>
        You can add friends with their Pulse username.
        {backend.kind === 'mock' && (
          <>
            {' '}
            Try <code>mika</code> or <code>rio.wav</code>.
          </>
        )}
      </p>
      <form className={cls('add-friend-form', state && (state.ok ? 'ok' : 'err'))} onSubmit={submit}>
        <input
          autoFocus
          placeholder="You can add friends with their Pulse username."
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setState(null);
          }}
        />
        <button className="btn primary" disabled={!name.trim() || busy}>
          Send Friend Request
        </button>
      </form>
      {state && <p className={state.ok ? 'success-text' : 'error-text'}>{state.text}</p>}
    </div>
  );
}

function ActiveNow() {
  const relationships = useStore((s) => s.relationships);
  const voice = useStore((s) => s.voice);
  const users = useStore((s) => s.users);
  const channels = useStore((s) => s.channels);
  const servers = useStore((s) => s.servers);
  const active = Object.values(relationships)
    .filter((r) => r.type === 'friend' && voice[r.userId])
    .map((r) => ({ u: users[r.userId], v: voice[r.userId] }))
    .filter((x) => x.u);
  return (
    <aside className="active-now">
      <h3>Active Now</h3>
      {active.length === 0 ? (
        <div className="active-empty">
          <b>It's quiet for now…</b>
          <p>When a friend starts an activity — like hanging out in voice — we'll show it here!</p>
        </div>
      ) : (
        active.map(({ u, v }) => {
          const ch = channels[v.channelId];
          const server = ch?.serverId ? servers[ch.serverId] : undefined;
          return (
            <div key={u.id} className="active-card">
              <div className="row gap">
                <Avatar user={u} size={32} presence />
                <div>
                  <b>{u.displayName}</b>
                  <small>{ch?.serverId && server ? `${ch.name} — ${server.name}` : 'In a call'}</small>
                </div>
              </div>
              {ch?.serverId && (
                <button className="btn secondary small full" onClick={() => selectChannel(ch.id)}>
                  Join Voice
                </button>
              )}
            </div>
          );
        })
      )}
    </aside>
  );
}

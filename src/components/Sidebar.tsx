import {
  ChevronDown,
  Gem,
  Hash,
  HeadphoneOff,
  Headphones,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Plus,
  Search,
  Settings,
  Trash2,
  UserPlus,
  Users,
  Video,
  Volume2,
  X,
  Pencil,
  Signal,
  Lock,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { backend } from '../api/backend';
import { callManager, useCall } from '../calls/CallManager';
import { cls } from '../lib/format';
import { PREMIUM_NAME } from '../lib/premium';
import { confirmAction, goHome, openModal, run, selectChannel, showProfile } from '../state/actions';
import { channelLabel, dmPartner, sortedServerChannels, useStore } from '../state/store';
import type { Channel, ID, StatusSetting } from '../types';
import { Avatar, IconButton, Menu, PresenceDot, presenceLabel, type MenuItem, VerifiedMark } from './ui';

// ── Server channels ───────────────────────────────────

export function ChannelSidebar({ serverId }: { serverId: ID }) {
  const server = useStore((s) => s.servers[serverId]);
  const channelsMap = useStore((s) => s.channels);
  const me = useStore((s) => s.me)!;
  const route = useStore((s) => s.route);
  const unread = useStore((s) => s.unread);
  const mentions = useStore((s) => s.mentions);
  const voice = useStore((s) => s.voice);
  const users = useStore((s) => s.users);
  const call = useCall();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  const channels = useMemo(() => sortedServerChannels(channelsMap, serverId), [channelsMap, serverId]);
  if (!server) return null;
  const isOwner = server.ownerId === me.id;
  const text = channels.filter((c) => c.type === 'text');
  const voiceChannels = channels.filter((c) => c.type === 'voice');

  const menuItems: (MenuItem | 'sep')[] = [
    server.private
      ? isOwner
        ? { label: 'Make join codes', icon: <UserPlus size={16} />, onClick: () => openModal({ kind: 'settings', tab: 'developer' }) }
        : 'sep' as const
      : { label: 'Invite People', icon: <UserPlus size={16} />, onClick: () => openModal({ kind: 'invite', serverId }) },
    ...(isOwner
      ? [
          { label: 'Server Settings', icon: <Settings size={16} />, onClick: () => openModal({ kind: 'serverSettings', serverId }) },
          { label: 'Create Text Channel', icon: <Hash size={16} />, onClick: () => openModal({ kind: 'createChannel', serverId, type: 'text' }) },
          { label: 'Create Voice Channel', icon: <Volume2 size={16} />, onClick: () => openModal({ kind: 'createChannel', serverId, type: 'voice' }) },
        ]
      : []),
    'sep' as const,
    isOwner
      ? {
          label: 'Delete Server',
          icon: <Trash2 size={16} />,
          danger: true,
          onClick: () =>
            confirmAction({
              title: `Delete '${server.name}'`,
              body: 'This permanently deletes the server, its channels and every message in it. This cannot be undone.',
              confirmLabel: 'Delete Server',
              danger: true,
              onConfirm: () => run(() => backend.deleteServer(serverId)),
            }),
        }
      : {
          label: 'Leave Server',
          icon: <LogOut size={16} />,
          danger: true,
          onClick: () =>
            confirmAction({
              title: `Leave '${server.name}'`,
              body: "You won't be able to rejoin unless you're re-invited.",
              confirmLabel: 'Leave Server',
              danger: true,
              onConfirm: () => run(() => backend.leaveServer(serverId)),
            }),
        },
  ];

  return (
    <>
      <button
        className={cls('sidebar-header server-header', menu && 'open')}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu(menu ? null : { x: r.left + 8, y: r.bottom + 4 });
        }}
      >
        <span className="truncate">
          {server.private && <Lock size={14} className="private-lock" aria-label="Private chat" />} {server.name}
        </span>
        {menu ? <X size={18} /> : <ChevronDown size={18} />}
      </button>
      {menu && <Menu items={menuItems} x={menu.x} y={menu.y} onClose={() => setMenu(null)} />}
      <div className="sidebar-scroll">
        <SectionHeader label="Text Channels" onAdd={isOwner ? () => openModal({ kind: 'createChannel', serverId, type: 'text' }) : undefined} />
        {text.map((c) => (
          <ChannelRow
            key={c.id}
            channel={c}
            active={route.channelId === c.id}
            unread={!!unread[c.id]}
            mentions={mentions[c.id] ?? 0}
            canEdit={isOwner}
          />
        ))}
        <SectionHeader label="Voice Channels" onAdd={isOwner ? () => openModal({ kind: 'createChannel', serverId, type: 'voice' }) : undefined} />
        {voiceChannels.map((c) => {
          const inside = Object.values(voice)
            .filter((v) => v.channelId === c.id)
            .sort((a, b) => a.joinedAt - b.joinedAt);
          return (
            <div key={c.id}>
              <ChannelRow channel={c} active={route.channelId === c.id} unread={false} mentions={0} canEdit={isOwner} connected={call.channelId === c.id} />
              {inside.length > 0 && (
                <div className="voice-users">
                  {inside.map((v) => {
                    const u = users[v.userId];
                    if (!u) return null;
                    return (
                      <div key={v.userId} className="voice-user" onClick={(e) => showProfile(u.id, { x: e.clientX + 12, y: e.clientY - 40 }, serverId)}>
                        <Avatar user={u} size={22} speaking={call.channelId === c.id && !!call.speaking[u.id]} />
                        <span className="truncate">{u.displayName}</span>
                        <span className="voice-user-icons">
                          {v.screen && <span className="live-pill">LIVE</span>}
                          {v.video && <Video size={14} />}
                          {v.deafened ? <HeadphoneOff size={14} /> : v.muted && <MicOff size={14} />}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

function SectionHeader({ label, onAdd }: { label: string; onAdd?: () => void }) {
  return (
    <div className="section-header">
      <span>{label}</span>
      {onAdd && (
        <button className="section-add" onClick={onAdd} data-tip={`Create ${label.replace(/s$/, '').replace('Channel', 'channel')}`} aria-label="Create channel">
          <Plus size={16} />
        </button>
      )}
    </div>
  );
}

function ChannelRow({
  channel,
  active,
  unread,
  mentions,
  canEdit,
  connected,
}: {
  channel: Channel;
  active: boolean;
  unread: boolean;
  mentions: number;
  canEdit: boolean;
  connected?: boolean;
}) {
  const Icon = channel.type === 'voice' ? Volume2 : Hash;
  return (
    <div className={cls('channel-row', active && 'active', unread && 'unread', connected && 'connected')} onClick={() => selectChannel(channel.id)} role="button">
      <Icon size={18} className="channel-icon" />
      <span className="truncate">{channel.name}</span>
      <span className="channel-row-actions">
        {mentions > 0 && <span className="count-badge">{mentions}</span>}
        {canEdit && (
          <button
            className="row-action"
            data-tip="Edit Channel"
            aria-label="Edit channel"
            onClick={(e) => {
              e.stopPropagation();
              openModal({ kind: 'editChannel', channelId: channel.id });
            }}
          >
            <Settings size={14} />
          </button>
        )}
      </span>
    </div>
  );
}

// ── Direct messages ───────────────────────────────────

export function DMSidebar() {
  const channels = useStore((s) => s.channels);
  const users = useStore((s) => s.users);
  const me = useStore((s) => s.me)!;
  const route = useStore((s) => s.route);
  const unread = useStore((s) => s.unread);
  const mentions = useStore((s) => s.mentions);
  const voice = useStore((s) => s.voice);
  const pending = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'incoming').length);

  const dms = useMemo(
    () =>
      Object.values(channels)
        .filter((c) => c.serverId === null && (c.lastMessageAt > 0 || c.id === route.channelId))
        .sort((a, b) => b.lastMessageAt - a.lastMessageAt),
    [channels, route.channelId],
  );

  return (
    <>
      <div className="sidebar-header">
        <button className="search-btn" onClick={() => openModal({ kind: 'newDM' })}>
          <Search size={14} /> Find or start a conversation
        </button>
      </div>
      <div className="sidebar-scroll">
        <div className={cls('nav-row', route.serverId === '@me' && !route.channelId && 'active')} onClick={() => goHome(null)} role="button">
          <Users size={20} />
          <span>Friends</span>
          {pending > 0 && <span className="count-badge">{pending}</span>}
        </div>
        <div className="nav-row premium-row" onClick={() => openModal({ kind: 'settings', tab: 'premium' })} role="button">
          <Gem size={20} />
          <span>{PREMIUM_NAME}</span>
        </div>
        <div className="section-header">
          <span>Direct Messages</span>
          <button className="section-add" onClick={() => openModal({ kind: 'newDM' })} data-tip="Create DM" aria-label="Create DM">
            <Plus size={16} />
          </button>
        </div>
        {dms.length === 0 && <p className="empty-hint">No conversations yet. Say hi to a friend!</p>}
        {dms.map((c) => {
          const partner = users[dmPartner(c, me.id) ?? ''];
          if (!partner) return null;
          const inCall = Object.values(voice).some((v) => v.channelId === c.id);
          return (
            <div
              key={c.id}
              className={cls('dm-row', route.channelId === c.id && 'active', unread[c.id] && 'unread')}
              onClick={() => goHome(c.id)}
              role="button"
            >
              <Avatar user={partner} size={32} presence />
              <div className="dm-row-text">
                <span className="dm-name">
                  <span className="truncate">{channelLabel(c, users, me.id)}</span>
                  <VerifiedMark user={partner} size={14} />
                </span>
                {inCall ? <small className="in-call">In a call</small> : partner.customStatus && <small className="truncate">{partner.customStatus}</small>}
              </div>
              {(mentions[c.id] ?? 0) > 0 && <span className="count-badge">{mentions[c.id]}</span>}
            </div>
          );
        })}
      </div>
    </>
  );
}

// ── Voice connection + user panel ─────────────────────

export function VoiceBar() {
  const call = useCall();
  const channel = useStore((s) => (call.channelId ? s.channels[call.channelId] : undefined));
  const server = useStore((s) => (channel?.serverId ? s.servers[channel.serverId] : undefined));
  const users = useStore((s) => s.users);
  const meId = useStore((s) => s.me?.id);
  if (!call.channelId || !channel) return null;
  const states = Object.values(call.connection);
  const quality = states.length === 0 ? 'waiting' : states.every((s) => s === 'connected') ? 'good' : states.some((s) => s === 'failed') ? 'bad' : 'connecting';
  const label =
    quality === 'good' ? 'Voice Connected' : quality === 'bad' ? 'Connection Trouble' : quality === 'connecting' ? 'Connecting…' : channel.serverId ? 'Voice Connected' : 'Calling…';
  return (
    <div className="voice-bar">
      <div className="voice-bar-top">
        <div className={cls('voice-status', `q-${quality}`)}>
          <Signal size={16} />
          <div>
            <strong>{label}</strong>
            <button className="link" onClick={() => selectChannelOrDM(channel)}>
              {channel.serverId ? `${channel.name} / ${server?.name ?? ''}` : channelLabel(channel, users, meId)}
            </button>
          </div>
        </div>
        <IconButton label="Disconnect" onClick={() => callManager.leave()} danger>
          <PhoneOff size={18} />
        </IconButton>
      </div>
      <div className="voice-bar-actions">
        <button className={cls('pill-btn', call.video && 'on')} onClick={() => callManager.toggleCamera()}>
          <Video size={16} /> Camera
        </button>
        <button className={cls('pill-btn', call.screen && 'on')} onClick={() => callManager.toggleScreen()}>
          <MonitorUp size={16} /> Screen
        </button>
      </div>
    </div>
  );
}

function selectChannelOrDM(ch: Channel) {
  if (ch.serverId) selectChannel(ch.id);
  else goHome(ch.id);
}

export function UserPanel() {
  const me = useStore((s) => s.me)!;
  const call = useCall();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [editingStatus, setEditingStatus] = useState(false);
  const [statusText, setStatusText] = useState(me.customStatus);

  const setStatus = (status: StatusSetting) => run(() => backend.updateMe({ status }));
  const statuses: StatusSetting[] = ['online', 'idle', 'dnd', 'invisible'];

  return (
    <div className="user-panel">
      <button
        className="me-chip"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu(menu ? null : { x: r.left, y: r.top - 8 });
        }}
      >
        <Avatar user={{ ...me, presence: me.status === 'invisible' ? 'offline' : me.status }} size={34} presence />
        <div className="me-chip-text">
          <strong className="truncate">{me.displayName}</strong>
          <small className="truncate">{me.customStatus || me.username}</small>
        </div>
      </button>
      <IconButton label={call.muted ? 'Unmute' : 'Mute'} onClick={() => callManager.toggleMute()} className={cls(call.muted && 'off')}>
        {call.muted ? <MicOff size={18} /> : <Mic size={18} />}
      </IconButton>
      <IconButton label={call.deafened ? 'Undeafen' : 'Deafen'} onClick={() => callManager.toggleDeafen()} className={cls(call.deafened && 'off')}>
        {call.deafened ? <HeadphoneOff size={18} /> : <Headphones size={18} />}
      </IconButton>
      <IconButton label="User Settings" onClick={() => openModal({ kind: 'settings' })}>
        <Settings size={18} />
      </IconButton>

      {menu && (
        <Menu
          x={menu.x}
          y={menu.y}
          align="above"
          onClose={() => setMenu(null)}
          items={[
            ...statuses.map((st) => ({
              label: presenceLabel(st),
              icon: <PresenceDot presence={st === 'invisible' ? 'invisible' : st} inline />,
              hint: st === 'dnd' ? 'You will not receive notifications' : st === 'invisible' ? "You'll appear offline" : undefined,
              onClick: () => setStatus(st),
            })),
            'sep' as const,
            {
              label: me.customStatus ? 'Edit Custom Status' : 'Set Custom Status',
              icon: <MessageSquare size={16} />,
              onClick: () => {
                setStatusText(me.customStatus);
                setEditingStatus(true);
              },
            },
            { label: 'Edit Profile', icon: <Pencil size={16} />, onClick: () => openModal({ kind: 'settings', tab: 'profile' }) },
            { label: 'View Profile', icon: <Users size={16} />, onClick: () => showProfile(me.id, { x: 80, y: window.innerHeight - 520 }) },
          ]}
        />
      )}
      {editingStatus && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setEditingStatus(false)}>
          <form
            className="modal small"
            onSubmit={async (e) => {
              e.preventDefault();
              await run(() => backend.updateMe({ customStatus: statusText.trim() }));
              setEditingStatus(false);
            }}
          >
            <div className="modal-head">
              <h2>Set a custom status</h2>
            </div>
            <div className="modal-body">
              <input autoFocus className="input" maxLength={128} placeholder="What's happening?" value={statusText} onChange={(e) => setStatusText(e.target.value)} />
            </div>
            <div className="modal-foot">
              {me.customStatus && (
                <button
                  type="button"
                  className="btn ghost"
                  onClick={async () => {
                    await run(() => backend.updateMe({ customStatus: '' }));
                    setEditingStatus(false);
                  }}
                >
                  Clear status
                </button>
              )}
              <button type="submit" className="btn primary">
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

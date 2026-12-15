import { Camera, Check, Copy, ExternalLink, Hash, Link as LinkIcon, Search, Trash2, Volume2 } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { backend } from '../../api/backend';
import { inviteUrl } from '../../config';
import { cls } from '../../lib/format';
import { closeModal, confirmAction, openDM, run, selectChannel, selectServer, sendMessage } from '../../state/actions';
import { get, set, toast, useStore, type Modal as ModalT } from '../../state/store';
import type { ID } from '../../types';
import { SettingsModal } from '../settings/SettingsModal';
import { Avatar, Field, Modal, Spinner } from '../ui';
import { ServerSettingsModal } from './ServerSettingsModal';

export function ModalHost() {
  const modal = useStore((s) => s.modal);
  if (!modal) return null;
  switch (modal.kind) {
    case 'addServer':
      return <AddServerModal />;
    case 'createChannel':
      return <CreateChannelModal serverId={modal.serverId} initialType={modal.type} />;
    case 'editChannel':
      return <EditChannelModal channelId={modal.channelId} />;
    case 'serverSettings':
      return <ServerSettingsModal serverId={modal.serverId} />;
    case 'invite':
      return <InviteModal serverId={modal.serverId} />;
    case 'settings':
      return <SettingsModal initialTab={modal.tab} />;
    case 'newDM':
      return <NewDMModal />;
    case 'image':
      return <ImageModal url={modal.url} name={modal.name} />;
    case 'confirm':
      return <ConfirmModal modal={modal} />;
  }
}

/** Pick an image file and hand back the uploaded URL. */
export function ImagePicker({
  value,
  onChange,
  purpose,
  size = 80,
  label = 'Upload',
  round = true,
}: {
  value: string | null;
  onChange: (url: string | null) => void;
  purpose: 'avatar' | 'icon' | 'banner';
  size?: number;
  label?: string;
  round?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <label className={cls('image-picker', round && 'round')} style={{ width: size, height: size }}>
      {value ? <img src={value} alt="" /> : <span className="image-picker-empty">{busy ? <Spinner /> : <><Camera size={22} /><small>{label}</small></>}</span>}
      <input
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setBusy(true);
          const att = await run(() => backend.uploadFile(file, purpose));
          setBusy(false);
          if (att) onChange(att.url);
        }}
      />
    </label>
  );
}

function AddServerModal() {
  const me = useStore((s) => s.me)!;
  const [mode, setMode] = useState<'choose' | 'create' | 'join'>('choose');
  const [name, setName] = useState(`${me.displayName}'s server`);
  const [icon, setIcon] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const server = await run(() => backend.createServer({ name, iconUrl: icon }));
    setBusy(false);
    if (server) {
      closeModal();
      // SERVER_CREATE arrives over the gateway; wait a tick for it.
      setTimeout(() => selectServer(server.id), 50);
    }
  };

  const join = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const server = await run(() => backend.joinServer(code));
    setBusy(false);
    if (server) {
      closeModal();
      setTimeout(() => selectServer(server.id), 50);
      toast(`Welcome to ${server.name}!`, 'success');
    }
  };

  if (mode === 'choose')
    return (
      <Modal onClose={closeModal} title="Add a server" subtitle="Your server is where you and your friends hang out. Make yours and start talking.">
        <div className="modal-body">
          <button className="choice" onClick={() => setMode('create')}>
            <span className="choice-icon">✨</span>
            <span>
              <b>Create My Own</b>
              <small>Start fresh with a text and a voice channel</small>
            </span>
          </button>
          <button className="choice" onClick={() => setMode('join')}>
            <span className="choice-icon">🔗</span>
            <span>
              <b>Join a Server</b>
              <small>Got an invite code? Jump right in</small>
            </span>
          </button>
        </div>
      </Modal>
    );

  if (mode === 'create')
    return (
      <Modal onClose={closeModal} title="Customize your server" subtitle="Give your new server a personality with a name and an icon. You can always change it later.">
        <form onSubmit={create}>
          <div className="modal-body center">
            <ImagePicker value={icon} onChange={setIcon} purpose="icon" label="Icon" />
            <Field label="Server name">
              <input className="input" autoFocus value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
            </Field>
          </div>
          <div className="modal-foot">
            <button type="button" className="btn ghost" onClick={() => setMode('choose')}>
              Back
            </button>
            <button className="btn primary" disabled={busy || name.trim().length < 2}>
              {busy ? <Spinner size={16} /> : 'Create'}
            </button>
          </div>
        </form>
      </Modal>
    );

  return (
    <Modal onClose={closeModal} title="Join a server" subtitle="Enter an invite below to join an existing server.">
      <form onSubmit={join}>
        <div className="modal-body">
          <Field label="Invite link or code">
            <input className="input" autoFocus placeholder={backend.kind === 'mock' ? 'pixelpals' : 'k7q2mx9a'} value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <div className="hint-box">
            <b>Invites look like</b>
            <code>{backend.kind === 'mock' ? 'pixelpals' : 'k7q2mx9a'}</code>
            <code>{inviteUrl(backend.kind === 'mock' ? 'pixelpals' : 'k7q2mx9a')}</code>
          </div>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn ghost" onClick={() => setMode('choose')}>
            Back
          </button>
          <button className="btn primary" disabled={busy || !code.trim()}>
            {busy ? <Spinner size={16} /> : 'Join Server'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CreateChannelModal({ serverId, initialType }: { serverId: ID; initialType: 'text' | 'voice' }) {
  const [type, setType] = useState(initialType);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const preview = type === 'text' ? name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\-_]/g, '') : name;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ch = await run(() => backend.createChannel(serverId, { name, type }));
    setBusy(false);
    if (ch) {
      closeModal();
      if (ch.type === 'text') setTimeout(() => selectChannel(ch.id), 50);
    }
  };
  return (
    <Modal onClose={closeModal} title="Create Channel">
      <form onSubmit={submit}>
        <div className="modal-body">
          <span className="field-label">Channel type</span>
          {(['text', 'voice'] as const).map((t) => (
            <label key={t} className={cls('radio-card', type === t && 'selected')}>
              <input type="radio" name="type" checked={type === t} onChange={() => setType(t)} />
              {t === 'text' ? <Hash size={22} /> : <Volume2 size={22} />}
              <span>
                <b>{t === 'text' ? 'Text' : 'Voice'}</b>
                <small>{t === 'text' ? 'Send messages, images, GIFs, emoji and opinions' : 'Hang out with voice, video and screen share'}</small>
              </span>
            </label>
          ))}
          <Field label="Channel name">
            <div className="input-with-icon">
              {type === 'text' ? <Hash size={16} /> : <Volume2 size={16} />}
              <input className="input" autoFocus placeholder={type === 'text' ? 'new-channel' : 'Hangout'} value={type === 'text' ? preview : name} onChange={(e) => setName(e.target.value)} maxLength={100} />
            </div>
          </Field>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn ghost" onClick={closeModal}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !name.trim()}>
            Create Channel
          </button>
        </div>
      </form>
    </Modal>
  );
}

function EditChannelModal({ channelId }: { channelId: ID }) {
  const ch = useStore((s) => s.channels[channelId]);
  const [name, setName] = useState(ch?.name ?? '');
  const [topic, setTopic] = useState(ch?.topic ?? '');
  if (!ch) return null;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const out = await run(() => backend.updateChannel(channelId, { name, topic }), 'Channel updated');
    if (out) closeModal();
  };
  return (
    <Modal onClose={closeModal} title={ch.type === 'text' ? `#${ch.name}` : ch.name} subtitle="Channel settings">
      <form onSubmit={save}>
        <div className="modal-body">
          <Field label="Channel name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
          </Field>
          {ch.type === 'text' && (
            <Field label="Channel topic" hint="Shown in the channel header.">
              <textarea className="input" rows={3} value={topic} maxLength={1024} onChange={(e) => setTopic(e.target.value)} placeholder="Let everyone know what this channel is about" />
            </Field>
          )}
        </div>
        <div className="modal-foot">
          <button
            type="button"
            className="btn danger-ghost"
            onClick={() =>
              confirmAction({
                title: 'Delete Channel',
                body: `Are you sure you want to delete ${ch.type === 'text' ? '#' : ''}${ch.name}? This cannot be undone.`,
                confirmLabel: 'Delete Channel',
                danger: true,
                onConfirm: () => run(() => backend.deleteChannel(channelId)),
              })
            }
          >
            <Trash2 size={16} /> Delete
          </button>
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={closeModal}>
            Cancel
          </button>
          <button className="btn primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}

function InviteModal({ serverId }: { serverId: ID }) {
  const server = useStore((s) => s.servers[serverId]);
  const relationships = useStore((s) => s.relationships);
  const users = useStore((s) => s.users);
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [sent, setSent] = useState<Set<ID>>(new Set());
  const [q, setQ] = useState('');

  useEffect(() => {
    void run(() => backend.createInvite(serverId)).then((c) => c && setCode(c));
  }, [serverId]);

  const friends = Object.values(relationships)
    .filter((r) => r.type === 'friend')
    .map((r) => users[r.userId])
    .filter((u) => u && !server?.memberIds.includes(u.id) && (!q || u.displayName.toLowerCase().includes(q.toLowerCase())));

  if (!server) return null;
  const copy = async () => {
    if (!code) return;
    await navigator.clipboard.writeText(inviteUrl(code)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const sendTo = async (userId: ID) => {
    if (!code) return;
    const ch = await run(() => backend.openDM(userId));
    if (!ch) return;
    set({ channels: { ...get().channels, [ch.id]: ch } });
    await sendMessage(ch.id, `Join me in **${server.name}**! Use invite code \`${code}\` or ${inviteUrl(code)}`);
    setSent((s) => new Set(s).add(userId));
  };

  return (
    <Modal onClose={closeModal} title={`Invite friends to ${server.name}`}>
      <div className="modal-body">
        <div className="input-with-icon">
          <Search size={16} />
          <input className="input" placeholder="Search for friends" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="invite-list">
          {friends.length === 0 && <p className="empty-hint">No friends to invite — share the link below instead.</p>}
          {friends.map((u) => (
            <div key={u.id} className="invite-row">
              <Avatar user={u} size={32} />
              <span className="grow truncate">{u.displayName}</span>
              <button className={cls('btn small', sent.has(u.id) ? 'ghost' : 'success')} disabled={sent.has(u.id) || !code} onClick={() => void sendTo(u.id)}>
                {sent.has(u.id) ? 'Sent' : 'Invite'}
              </button>
            </div>
          ))}
        </div>
        <Field label="Or, send a server invite code to a friend">
          <div className="copy-row">
            <LinkIcon size={16} />
            <input className="input" readOnly value={code ? `${code}  ·  ${inviteUrl(code)}` : 'Generating…'} />
            <button className={cls('btn small', copied ? 'success' : 'primary')} onClick={copy} disabled={!code}>
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </Field>
      </div>
    </Modal>
  );
}

function NewDMModal() {
  const relationships = useStore((s) => s.relationships);
  const users = useStore((s) => s.users);
  const servers = useStore((s) => s.servers);
  const me = useStore((s) => s.me)!;
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const friends = new Set(Object.values(relationships).filter((r) => r.type === 'friend').map((r) => r.userId));
    const known = new Set<ID>(friends);
    Object.values(servers).forEach((s) => s.memberIds.forEach((m) => known.add(m)));
    known.delete(me.id);
    const query = q.trim().toLowerCase();
    return [...known]
      .map((id) => users[id])
      .filter((u) => u && !u.bot && relationships[u.id]?.type !== 'blocked')
      .filter((u) => !query || u.displayName.toLowerCase().includes(query) || u.username.includes(query))
      .sort((a, b) => Number(friends.has(b.id)) - Number(friends.has(a.id)) || a.displayName.localeCompare(b.displayName))
      .slice(0, 50)
      .map((u) => ({ u, friend: friends.has(u.id) }));
  }, [relationships, users, servers, me.id, q]);

  return (
    <Modal onClose={closeModal} title="Start a conversation" subtitle="Message a friend or anyone you share a server with.">
      <div className="modal-body">
        <input className="input" autoFocus placeholder="Type a username or name" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="invite-list tall">
          {list.length === 0 && <p className="empty-hint">Nobody matches “{q}”.</p>}
          {list.map(({ u, friend }) => (
            <button
              key={u.id}
              className="invite-row clickable"
              onClick={() => {
                closeModal();
                void openDM(u.id);
              }}
            >
              <Avatar user={u} size={32} presence />
              <span className="grow truncate">
                {u.displayName} <small className="muted">{u.username}</small>
              </span>
              {friend && <small className="muted">Friend</small>}
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}

function ImageModal({ url, name }: { url: string; name?: string }) {
  return (
    <Modal onClose={closeModal} className="image-modal">
      <img src={url} alt={name ?? ''} />
      <a href={url} target="_blank" rel="noreferrer" download={name} className="link">
        <ExternalLink size={14} /> Open original
      </a>
    </Modal>
  );
}

function ConfirmModal({ modal }: { modal: Extract<ModalT, { kind: 'confirm' }> }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal onClose={closeModal} title={modal.title} className="small">
      <div className="modal-body">
        <p className="confirm-body">{modal.body}</p>
      </div>
      <div className="modal-foot">
        <button className="btn ghost" onClick={closeModal}>
          Cancel
        </button>
        <button
          className={cls('btn', modal.danger ? 'danger' : 'primary')}
          autoFocus
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await modal.onConfirm();
            } finally {
              setBusy(false);
              if (get().modal === modal) closeModal();
            }
          }}
        >
          {busy ? <Spinner size={16} /> : modal.confirmLabel}
        </button>
      </div>
    </Modal>
  );
}


import { Crown, Trash2, UserX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { backend } from '../../api/backend';
import { inviteUrl } from '../../config';
import { closeModal, confirmAction, run } from '../../state/actions';
import { useStore } from '../../state/store';
import type { ID } from '../../types';
import { SaveBar, SettingsLayout } from '../settings/SettingsLayout';
import { Avatar, Field } from '../ui';
import { ImagePicker } from './Modals';

type Tab = 'overview' | 'members' | 'invites' | 'delete';

export function ServerSettingsModal({ serverId }: { serverId: ID }) {
  const server = useStore((s) => s.servers[serverId]);
  const users = useStore((s) => s.users);
  const me = useStore((s) => s.me)!;
  const [tab, setTab] = useState<Tab>('overview');
  const [name, setName] = useState(server?.name ?? '');
  const [icon, setIcon] = useState<string | null>(server?.iconUrl ?? null);
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    if (tab === 'invites' && !code) void run(() => backend.createInvite(serverId)).then((c) => c && setCode(c));
  }, [tab, code, serverId]);

  if (!server) return null;
  const dirty = name !== server.name || icon !== server.iconUrl;

  return (
    <SettingsLayout<Tab>
      active={tab}
      onSelect={(t) => {
        if (t === 'delete') {
          confirmAction({
            title: `Delete '${server.name}'`,
            body: 'This permanently deletes the server, its channels and every message in it. This cannot be undone.',
            confirmLabel: 'Delete Server',
            danger: true,
            onConfirm: () => run(() => backend.deleteServer(serverId)),
          });
          return;
        }
        setTab(t);
      }}
      onClose={closeModal}
      sections={[
        {
          title: server.name,
          items: [
            { id: 'overview', label: 'Overview' },
            { id: 'members', label: 'Members' },
            { id: 'invites', label: 'Invites' },
          ],
        },
        { items: [{ id: 'delete', label: 'Delete Server', danger: true, icon: <Trash2 size={16} /> }] },
      ]}
    >
      {tab === 'overview' && (
        <>
          <h2>Server Overview</h2>
          <div className="row gap-lg align-start">
            <div className="col center">
              <ImagePicker value={icon} onChange={setIcon} purpose="icon" size={100} label="Upload image" />
              {icon && (
                <button className="link small" onClick={() => setIcon(null)}>
                  Remove
                </button>
              )}
            </div>
            <div className="grow">
              <Field label="Server name">
                <input className="input" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
              </Field>
              <p className="muted small">We recommend an image of at least 512×512 for the server icon.</p>
            </div>
          </div>
          <SaveBar
            visible={dirty}
            onReset={() => {
              setName(server.name);
              setIcon(server.iconUrl);
            }}
            onSave={() => run(() => backend.updateServer(serverId, { name, iconUrl: icon }), 'Server updated')}
          />
        </>
      )}
      {tab === 'members' && (
        <>
          <h2>Members</h2>
          <p className="muted">{server.memberIds.length} members</p>
          <div className="member-table">
            {server.memberIds.map((id) => {
              const u = users[id];
              if (!u) return null;
              return (
                <div key={id} className="member-table-row">
                  <Avatar user={u} size={32} presence />
                  <div className="grow">
                    <b>{u.displayName}</b> {id === server.ownerId && <Crown size={14} className="owner-crown" />}
                    <small className="muted"> {u.username}</small>
                  </div>
                  {id !== me.id && id !== server.ownerId && (
                    <button
                      className="btn danger-ghost small"
                      onClick={() =>
                        confirmAction({
                          title: `Kick ${u.displayName}`,
                          body: `They'll be removed from ${server.name} but can rejoin with a new invite.`,
                          confirmLabel: 'Kick',
                          danger: true,
                          onConfirm: () => run(() => backend.kickMember(serverId, id)),
                        })
                      }
                    >
                      <UserX size={14} /> Kick
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
      {tab === 'invites' && (
        <>
          <h2>Invites</h2>
          <p className="muted">Share this code or link. Anyone with it can join {server.name}.</p>
          <div className="invite-code-big">{code ?? '…'}</div>
          {code && (
            <button className="btn primary" onClick={() => navigator.clipboard.writeText(inviteUrl(code)).then(() => undefined, () => undefined)}>
              Copy invite link
            </button>
          )}
        </>
      )}
    </SettingsLayout>
  );
}

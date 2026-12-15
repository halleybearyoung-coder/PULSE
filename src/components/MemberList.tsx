import { Crown } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { backend } from '../api/backend';
import { cls } from '../lib/format';
import { showProfile } from '../state/actions';
import { get, set, useStore } from '../state/store';
import type { ID, User } from '../types';
import { Avatar, VerifiedMark } from './ui';

const fetched = new Set<ID>();

export function MemberList({ serverId }: { serverId: ID }) {
  const server = useStore((s) => s.servers[serverId]);
  const users = useStore((s) => s.users);
  const voice = useStore((s) => s.voice);

  useEffect(() => {
    if (fetched.has(serverId)) return;
    fetched.add(serverId);
    backend
      .listMembers(serverId)
      .then((list) => {
        const s = get();
        const next = { ...s.users };
        for (const u of list) next[u.id] = s.me?.id === u.id ? { ...next[u.id], ...u } : u;
        set({ users: next });
      })
      .catch(() => fetched.delete(serverId));
  }, [serverId]);

  const { online, offline } = useMemo(() => {
    const members = (server?.memberIds ?? []).map((id) => users[id]).filter(Boolean) as User[];
    const byName = (a: User, b: User) => a.displayName.localeCompare(b.displayName);
    return {
      online: members.filter((u) => u.presence !== 'offline').sort(byName),
      offline: members.filter((u) => u.presence === 'offline').sort(byName),
    };
  }, [server, users]);

  if (!server) return null;

  const row = (u: User) => (
    <div
      key={u.id}
      className={cls('member-row', u.presence === 'offline' && 'offline')}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        showProfile(u.id, { x: r.left - 316, y: r.top }, serverId);
      }}
      role="button"
    >
      <Avatar user={u} size={32} presence />
      <div className="member-text">
        <span className="member-name">
          <span className="truncate">{u.displayName}</span>
          <VerifiedMark user={u} size={14} />
          {u.id === server.ownerId && (
            <span className="owner-crown" data-tip="Server Owner">
              <Crown size={14} />
            </span>
          )}
          {u.bot && <span className="tag">BOT</span>}
        </span>
        {voice[u.id] ? <small className="in-call">In voice</small> : u.customStatus && <small className="truncate">{u.customStatus}</small>}
      </div>
    </div>
  );

  return (
    <aside className="members">
      <h5>Online — {online.length}</h5>
      {online.map(row)}
      {offline.length > 0 && <h5>Offline — {offline.length}</h5>}
      {offline.map(row)}
    </aside>
  );
}

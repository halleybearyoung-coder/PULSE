import { Check, MessageSquare, Pencil, Phone, UserPlus, Clock, UserMinus, Ban } from 'lucide-react';
import type { CSSProperties } from 'react';
import { backend } from '../api/backend';
import { cls, formatShortDate } from '../lib/format';
import { renderMarkdown } from '../lib/markdown';
import { callUser, confirmAction, openDM, openModal, run } from '../state/actions';
import { set, useStore } from '../state/store';
import type { User } from '../types';
import { useMdContext } from './MessageItem';
import { Avatar, BadgeIcons, Popover, NameMarks } from './ui';
import { isLila, LILA_RED } from '../lib/lila';

/** Surge's two-colour theme wins if you picked one; otherwise Lila Bringhursts get a red profile. */
export function profileTheme(user: Pick<User, 'premium' | 'themeColors' | 'accentColor' | 'bannerUrl' | 'lilaSince'>): {
  banner: CSSProperties;
  card: CSSProperties;
  themed: boolean;
} {
  const surge = user.premium === 'full' && !!user.themeColors;
  const colors: [string, string] | null = surge ? user.themeColors! : isLila(user) ? [LILA_RED, '#5a0710'] : null;
  const banner: CSSProperties =
    user.premium === 'full' && user.bannerUrl
      ? { backgroundImage: `url(${user.bannerUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }
      : { background: colors ? colors[0] : user.accentColor };
  const card: CSSProperties = colors ? ({ '--theme-a': colors[0], '--theme-b': colors[1] } as CSSProperties) : {};
  return { banner, card, themed: !!colors };
}

export function ProfileBody({ user, variant, serverId }: { user: User; variant: 'popover' | 'panel' | 'preview'; serverId?: string }) {
  const me = useStore((s) => s.me);
  const rel = useStore((s) => s.relationships[user.id]);
  const server = useStore((s) => (serverId ? s.servers[serverId] : undefined));
  const voice = useStore((s) => s.voice[user.id]);
  const md = useMdContext();
  const { banner, card, themed } = profileTheme(user);
  const isMe = me?.id === user.id;
  const presence = isMe && me?.status === 'invisible' ? 'offline' : user.presence;

  return (
    <div className={cls('profile', `profile-${variant}`, themed && 'themed')} style={card}>
      <div className="profile-banner" style={banner} />
      <div className="profile-top">
        <div className="profile-avatar">
          <Avatar user={{ ...user, presence }} size={variant === 'panel' ? 80 : 84} presence />
        </div>
        <BadgeIcons user={user} serverOwner={server?.ownerId === user.id} />
      </div>
      <div className="profile-inner">
        <div className="profile-names">
          <h3>
            {user.displayName} <NameMarks user={user} size={18} />
          </h3>
          <div className="profile-handle">
            <span>{user.username}</span>
            {user.pronouns && (
              <>
                <span className="dot">•</span>
                <span>{user.pronouns}</span>
              </>
            )}
            {user.bot && <span className="tag">BOT</span>}
          </div>
          {user.customStatus && <div className="profile-status">{user.customStatus}</div>}
        </div>
        {voice && variant !== 'preview' && <div className="profile-voice">🔊 In a voice call</div>}
        {user.bio && (
          <section>
            <h5>About Me</h5>
            <div className="profile-bio">{renderMarkdown(user.bio, md)}</div>
          </section>
        )}
        <section>
          <h5>Member Since</h5>
          <div className="profile-since">{formatShortDate(user.createdAt)}</div>
        </section>
        {variant !== 'preview' && (
          <div className="profile-actions">
            {isMe ? (
              <button className="btn secondary full" onClick={() => openModal({ kind: 'settings', tab: 'profile' })}>
                <Pencil size={16} /> Edit Profile
              </button>
            ) : (
              <>
                {!user.bot && rel?.type !== 'blocked' && (
                  <button className="btn primary grow" onClick={() => void openDM(user.id)}>
                    <MessageSquare size={16} /> Message
                  </button>
                )}
                {!user.bot && <FriendButton userId={user.id} username={user.username} />}
                {!user.bot && rel?.type === 'friend' && (
                  <button className="btn secondary icon" data-tip="Start Voice Call" aria-label="Call" onClick={() => void callUser(user.id, false)}>
                    <Phone size={16} />
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function FriendButton({ userId, username }: { userId: string; username: string }) {
  const rel = useStore((s) => s.relationships[userId]);
  if (!rel)
    return (
      <button className="btn secondary icon" data-tip="Add Friend" aria-label="Add friend" onClick={() => run(() => backend.sendFriendRequest(username), 'Friend request sent')}>
        <UserPlus size={16} />
      </button>
    );
  if (rel.type === 'incoming')
    return (
      <button className="btn success icon" data-tip="Accept Friend Request" aria-label="Accept" onClick={() => run(() => backend.acceptFriend(userId))}>
        <Check size={16} />
      </button>
    );
  if (rel.type === 'outgoing')
    return (
      <button className="btn secondary icon" data-tip="Cancel Request" aria-label="Pending" onClick={() => run(() => backend.removeRelationship(userId))}>
        <Clock size={16} />
      </button>
    );
  if (rel.type === 'blocked')
    return (
      <button className="btn secondary" onClick={() => run(() => backend.removeRelationship(userId), 'Unblocked')}>
        <Ban size={16} /> Unblock
      </button>
    );
  return (
    <button
      className="btn secondary icon"
      data-tip="Remove Friend"
      aria-label="Remove friend"
      onClick={() =>
        confirmAction({
          title: `Remove '${username}'`,
          body: `Are you sure you want to remove ${username} from your friends?`,
          confirmLabel: 'Remove Friend',
          danger: true,
          onConfirm: () => run(() => backend.removeRelationship(userId)),
        })
      }
    >
      <UserMinus size={16} />
    </button>
  );
}

export function ProfileCardHost() {
  const card = useStore((s) => s.profileCard);
  const user = useStore((s) => (card ? s.users[card.userId] : undefined));
  if (!card || !user) return null;
  return (
    <Popover x={card.x} y={card.y} onClose={() => set({ profileCard: null })} className="profile-popover">
      <ProfileBody user={user} variant="popover" serverId={card.serverId} />
    </Popover>
  );
}

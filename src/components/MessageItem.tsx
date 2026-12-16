import { ArrowRight, CornerUpLeft, Download, EyeOff, FileText, Gem, Pencil, PhoneCall, Reply, SmilePlus, Trash2 } from 'lucide-react';
import { memo, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { backend } from '../api/backend';
import { isJumbo, replaceShortcodes } from '../lib/emoji';
import { cls, formatBytes, formatStamp, formatTime } from '../lib/format';
import { renderMarkdown, type MdContext } from '../lib/markdown';
import { PREMIUM_NAME } from '../lib/premium';
import { confirmAction, discardFailed, openModal, run, setReplyingTo, showProfile, toggleReaction } from '../state/actions';
import { mentionsMe, useStore, type UIMessage } from '../state/store';
import type { Attachment, User } from '../types';
import { EmojiPicker } from './EmojiPicker';
import { Avatar, VerifiedMark } from './ui';

export function useMdContext(): MdContext {
  const users = useStore((s) => s.users);
  const me = useStore((s) => s.me);
  return useMemo(() => {
    const usersByName = new Map<string, User>();
    for (const u of Object.values(users)) usersByName.set(u.username, u);
    return {
      usersByName,
      meUsername: me?.username,
      onMention: (u, el) => {
        const r = el.getBoundingClientRect();
        showProfile(u.id, { x: r.right + 8, y: r.top });
      },
    };
  }, [users, me?.username]);
}

function openProfileAt(userId: string, el: HTMLElement, serverId?: string) {
  const r = el.getBoundingClientRect();
  showProfile(userId, { x: r.right + 12, y: r.top }, serverId);
}

export const MessageItem = memo(function MessageItem({
  message: m,
  grouped,
  canModerate,
  serverId,
  md,
}: {
  message: UIMessage;
  grouped: boolean;
  canModerate: boolean;
  serverId?: string;
  md: MdContext;
}) {
  const author = useStore((s) => s.users[m.authorId]);
  const me = useStore((s) => s.me)!;
  const replyTo = useStore((s) => (m.replyToId ? s.messages[m.channelId]?.find((x) => x.id === m.replyToId) : undefined));
  const replyAuthor = useStore((s) => (replyTo ? s.users[replyTo.authorId] : undefined));
  const [editing, setEditing] = useState(false);
  const [picker, setPicker] = useState<{ x: number; y: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const name = author?.displayName ?? 'Unknown user';
  const isMine = m.authorId === me.id;
  /** Shown only in this browser (bot notes, command replies): nothing to react to or delete. */
  const local = m.id.startsWith('local-');

  if (m.kind === 'system' || m.kind === 'call') {
    return (
      <div className={cls('msg system', m.kind === 'call' && 'call')}>
        <span className="system-icon">{m.kind === 'call' ? <PhoneCall size={16} /> : <ArrowRight size={16} />}</span>
        <span>
          <b className="author" role="button" onClick={(e) => openProfileAt(m.authorId, e.currentTarget, serverId)}>
            {name}
          </b>{' '}
          {m.kind === 'call' ? 'started a call.' : m.content || 'joined the server. Say hi! 👋'}
        </span>
        <time className="stamp" title={new Date(m.createdAt).toLocaleString()}>
          {formatStamp(m.createdAt)}
        </time>
      </div>
    );
  }

  const highlighted = !isMine && (mentionsMe(m.content, me) || replyTo?.authorId === me.id);
  const jumbo = isJumbo(m.content);

  const onDelete = (shift: boolean) => {
    const del = () => run(() => backend.deleteMessage(m.channelId, m.id));
    if (shift) return void del();
    confirmAction({
      title: 'Delete Message',
      body: 'Are you sure you want to delete this message? (Tip: hold Shift when clicking delete to skip this.)',
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: del,
    });
  };

  return (
    <div
      ref={ref}
      className={cls('msg', grouped && 'grouped', highlighted && 'highlighted', m.pending && 'pending', m.failed && 'failed', m.replyToId && 'has-reply')}
      data-id={m.id}
    >
      {m.replyToId && (
        <div className="reply-ref">
          <CornerUpLeft size={14} className="reply-spine" />
          {replyTo ? (
            <>
              {replyAuthor && <Avatar user={replyAuthor} size={16} />}
              <b
                role="button"
                onClick={(e) => openProfileAt(replyTo.authorId, e.currentTarget, serverId)}
              >
                {replyAuthor?.displayName ?? 'Unknown'}
              </b>
              <span
                className="truncate reply-text"
                role="button"
                onClick={() => document.querySelector(`[data-id="${replyTo.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
              >
                {replyTo.content || (replyTo.attachments.length ? 'Click to see attachment' : '')}
              </span>
            </>
          ) : (
            <span className="muted">Original message was deleted or isn't loaded</span>
          )}
        </div>
      )}
      <div className="msg-row">
        <div className="msg-gutter">
          {grouped ? (
            <time className="gutter-time">{formatTime(m.createdAt)}</time>
          ) : author ? (
            <Avatar user={author} size={40} onClick={(e) => openProfileAt(author.id, e.currentTarget, serverId)} />
          ) : (
            <div className="avatar-ghost" />
          )}
        </div>
        <div className="msg-body">
          {!grouped && (
            <div className="msg-head">
              <span className="author" role="button" onClick={(e) => author && openProfileAt(author.id, e.currentTarget, serverId)}>
                {name}
              </span>
              <VerifiedMark user={author} />
              {author?.bot && <span className="tag">BOT</span>}
              {author && author.premium !== 'none' && (
                <span className="premium-mark" data-tip={`${PREMIUM_NAME} subscriber`}>
                  <Gem size={12} />
                </span>
              )}
              <time className="stamp" title={new Date(m.createdAt).toLocaleString()}>
                {formatStamp(m.createdAt)}
              </time>
            </div>
          )}
          {editing ? (
            <EditBox message={m} onDone={() => setEditing(false)} />
          ) : (
            m.content && (
              <div className={cls('msg-content', jumbo && 'jumbo')}>
                {renderMarkdown(m.content, md)}
                {m.editedAt && (
                  <span className="edited" title={new Date(m.editedAt).toLocaleString()}>
                    {' '}
                    (edited)
                  </span>
                )}
              </div>
            )
          )}
          {m.attachments.length > 0 && (
            <div className="attachments">
              {m.attachments.map((a) => (
                <AttachmentView key={a.id} a={a} />
              ))}
            </div>
          )}
          {m.reactions.length > 0 && (
            <div className="reactions">
              {m.reactions.map((r) => (
                <button
                  key={r.emoji}
                  className={cls('reaction', r.userIds.includes(me.id) && 'mine')}
                  onClick={() => toggleReaction(m.channelId, m.id, r.emoji)}
                  data-tip={reactionTip(r.userIds, useStore.getState().users, me.id)}
                >
                  <span>{r.emoji}</span>
                  <span className="count">{r.userIds.length}</span>
                </button>
              ))}
              <button
                className="reaction add"
                aria-label="Add reaction"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setPicker({ x: r.left, y: r.top - 8 });
                }}
              >
                <SmilePlus size={16} />
              </button>
            </div>
          )}
          {local && (
            <div className="ephemeral-note">
              <EyeOff size={12} /> Only you can see this
            </div>
          )}
          {m.failed && (
            <div className="failed-note">
              Message failed to send.{' '}
              <button className="link" onClick={() => discardFailed(m.channelId, m.nonce!)}>
                Dismiss
              </button>
            </div>
          )}
        </div>
      </div>
      {!m.pending && !m.failed && !local && !editing && (
        <div className="msg-actions">
          <button
            data-tip="Add Reaction"
            aria-label="Add reaction"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setPicker({ x: r.right, y: r.bottom + 4 });
            }}
          >
            <SmilePlus size={18} />
          </button>
          <button data-tip="Reply" aria-label="Reply" onClick={() => setReplyingTo(m.channelId, m.id)}>
            <Reply size={18} />
          </button>
          {isMine && (
            <button data-tip="Edit" aria-label="Edit" onClick={() => setEditing(true)}>
              <Pencil size={18} />
            </button>
          )}
          {(isMine || canModerate) && (
            <button data-tip="Delete" aria-label="Delete" className="danger" onClick={(e) => onDelete(e.shiftKey)}>
              <Trash2 size={18} />
            </button>
          )}
        </div>
      )}
      {picker && (
        <EmojiPicker
          x={picker.x}
          y={picker.y}
          align={picker.y > window.innerHeight / 2 ? 'above' : 'end'}
          onClose={() => setPicker(null)}
          onPick={(e) => {
            setPicker(null);
            const existing = m.reactions.find((r) => r.emoji === e);
            if (!existing?.userIds.includes(me.id)) toggleReaction(m.channelId, m.id, e);
          }}
        />
      )}
    </div>
  );
});

function reactionTip(ids: string[], users: Record<string, User>, meId: string): string {
  const names = ids.map((id) => (id === meId ? 'You' : (users[id]?.displayName ?? 'Someone')));
  if (names.length <= 3) return names.join(', ');
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
}

function AttachmentView({ a }: { a: Attachment }) {
  if (a.contentType.startsWith('image/')) {
    const maxW = 400;
    const maxH = 320;
    const scale = a.width && a.height ? Math.min(1, maxW / a.width, maxH / a.height) : 1;
    return (
      <img
        className="attachment-image"
        src={a.url}
        alt={a.name}
        style={a.width && a.height ? { width: a.width * scale, height: a.height * scale } : { maxWidth: maxW, maxHeight: maxH }}
        onClick={() => openModal({ kind: 'image', url: a.url, name: a.name })}
      />
    );
  }
  if (a.contentType.startsWith('video/')) return <video className="attachment-video" src={a.url} controls />;
  if (a.contentType.startsWith('audio/')) return <audio className="attachment-audio" src={a.url} controls />;
  return (
    <div className="attachment-file">
      <FileText size={30} />
      <div className="truncate">
        <a href={a.url} download={a.name} className="truncate">
          {a.name}
        </a>
        <small>{formatBytes(a.size)}</small>
      </div>
      <a href={a.url} download={a.name} className="icon-btn" aria-label="Download">
        <Download size={18} />
      </a>
    </div>
  );
}

function EditBox({ message, onDone }: { message: UIMessage; onDone: () => void }) {
  const [text, setText] = useState(message.content);
  const save = async () => {
    const next = replaceShortcodes(text.trim());
    if (!next) {
      onDone();
      return;
    }
    if (next !== message.content) await run(() => backend.editMessage(message.channelId, message.id, next));
    onDone();
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onDone();
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void save();
    }
  };
  return (
    <div className="edit-box">
      <textarea
        autoFocus
        value={text}
        rows={Math.min(10, text.split('\n').length)}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
        onFocus={(e) => e.currentTarget.setSelectionRange(text.length, text.length)}
      />
      <small>
        escape to <button className="link" onClick={onDone}>cancel</button> • enter to{' '}
        <button className="link" onClick={() => void save()}>
          save
        </button>
      </small>
    </div>
  );
}

import { ArrowRight, BarChart3, CalendarDays, Clock, CornerUpLeft, Download, EyeOff, FileText, Gem, Globe, MapPin, Pencil, PhoneCall, Reply, SmilePlus, Trash2 } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { backend } from '../api/backend';
import { isJumbo, replaceShortcodes } from '../lib/emoji';
import { cls, formatBytes, formatStamp, formatTime } from '../lib/format';
import { renderMarkdown, type MdContext } from '../lib/markdown';
import { cardEmoji, parseEvent, parsePoll, RSVP, type Poll, type PulseEvent } from '../lib/polls';
import { flipText, parseFlip, parseRoll, rollText, type Roll } from '../lib/fun';
import { gifLinks, isOnlyGif } from '../lib/gifs';
import { isBotChannel } from '../lib/pulseBot';
import { PREMIUM_NAME } from '../lib/premium';
import { sanitizeSuggestions } from '../lib/searchHtml';
import { confirmAction, discardFailed, openModal, run, sendMessage, setReplyingTo, showProfile, toggleReaction, vote } from '../state/actions';
import { mentionsMe, useStore, type UIMessage } from '../state/store';
import type { Attachment, SearchInfo, User } from '../types';
import { EmojiPicker } from './EmojiPicker';
import { Avatar, NameMarks } from './ui';
import { isLila } from '../lib/lila';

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
  const card = useMemo(() => parsePoll(m.content) ?? parseEvent(m.content), [m.content]);
  const roll = useMemo(() => parseRoll(m.content), [m.content]);
  const flip = useMemo(() => parseFlip(m.content), [m.content]);
  const gifs = useMemo(() => (card || roll || flip ? [] : gifLinks(m.content)), [m.content, card, roll, flip]);
  const fresh = useFreshAnimation(m, !!(roll || flip));
  const canAgain = !local && !m.pending && !m.failed && !isBotChannel(m.channelId);
  // A poll's votes (an event's RSVPs) show on the card, not as loose reactions.
  const reactions = card ? m.reactions.filter((r) => !cardEmoji(card).includes(r.emoji)) : m.reactions;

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
              <span className={cls('author', isLila(author) && 'lila-name')} role="button" onClick={(e) => author && openProfileAt(author.id, e.currentTarget, serverId)}>
                {name}
              </span>
              <NameMarks user={author} />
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
          ) : card ? (
            <VoteCard card={card} message={m} md={md} disabled={!!m.pending || !!m.failed || local} />
          ) : roll ? (
            <DiceCard roll={roll} fresh={fresh} again={canAgain ? () => void sendMessage(m.channelId, rollText(roll.rolls.length, roll.sides)) : undefined} />
          ) : flip ? (
            <CoinCard side={flip} fresh={fresh} again={canAgain ? () => void sendMessage(m.channelId, flipText()) : undefined} />
          ) : (
            m.content && !isOnlyGif(m.content) && (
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
          {gifs.length > 0 && !editing && (
            <div className="gif-embeds">
              {gifs.map((u) =>
                /\.mp4$/i.test(u) ? (
                  <video key={u} className="gif-embed" src={u} autoPlay loop muted playsInline />
                ) : (
                  <img key={u} className="gif-embed" src={u} alt="GIF" loading="lazy" onClick={() => openModal({ kind: 'image', url: u })} />
                ),
              )}
            </div>
          )}
          {m.search && <SearchSources search={m.search} />}
          {m.attachments.length > 0 && (
            <div className="attachments">
              {m.attachments.map((a) => (
                <AttachmentView key={a.id} a={a} />
              ))}
            </div>
          )}
          {reactions.length > 0 && (
            <div className="reactions">
              {reactions.map((r) => (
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

/** Dice and coin animations play once, for messages that just arrived (not when scrolling back). */
const played = new Set<string>();
function useFreshAnimation(m: UIMessage, enabled: boolean): boolean {
  const [fresh] = useState(() => {
    const key = m.nonce || m.id;
    if (!enabled || played.has(key) || Date.now() - m.createdAt > 8000 || matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    played.add(key);
    return true;
  });
  return fresh;
}

const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

function Die({ n, sides, i }: { n: number; sides: number; i: number }) {
  const style = { animationDelay: `${-i * 70}ms` };
  if (sides === 6)
    return (
      <div className="die d6" style={style} aria-label={String(n)}>
        {Array.from({ length: 9 }, (_, k) => (
          <span key={k} className={PIPS[n]?.includes(k) ? 'pip' : undefined} />
        ))}
      </div>
    );
  return (
    <div className="die numbered" style={style}>
      <span>{n}</span>
      <small>d{sides}</small>
    </div>
  );
}

function DiceCard({ roll, fresh, again }: { roll: Roll; fresh: boolean; again?: () => void }) {
  const [faces, setFaces] = useState(() => (fresh ? roll.rolls.map(() => 1) : roll.rolls));
  const [rolling, setRolling] = useState(fresh);
  useEffect(() => {
    if (!fresh) return;
    const spin = setInterval(() => setFaces(roll.rolls.map(() => 1 + Math.floor(Math.random() * roll.sides))), 90);
    const stop = setTimeout(() => {
      clearInterval(spin);
      setFaces(roll.rolls);
      setRolling(false);
    }, 1200);
    return () => {
      clearInterval(spin);
      clearTimeout(stop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className={cls('fun-card', rolling && 'rolling')}>
      <div className="dice-row">
        {faces.map((n, i) => (
          <Die key={i} n={n} sides={roll.sides} i={i} />
        ))}
      </div>
      <div className="fun-result">
        {rolling ? (
          'Rolling…'
        ) : (
          <>
            🎲 rolled <b>{roll.total}</b>
            {roll.rolls.length > 1 && <span className="muted"> ({roll.rolls.join(' + ')})</span>}
          </>
        )}
      </div>
      <div className="fun-foot">
        <span>
          {roll.rolls.length > 1 ? `${roll.rolls.length} dice, ` : ''}
          {roll.sides} sides
        </span>
        {again && !rolling && (
          <button className="link small" onClick={again}>
            Roll again
          </button>
        )}
      </div>
    </div>
  );
}

function CoinCard({ side, fresh, again }: { side: 'heads' | 'tails'; fresh: boolean; again?: () => void }) {
  const [flipping, setFlipping] = useState(fresh);
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => setFlipping(false), 1300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="fun-card">
      <div className="coin-stage">
        <div className={cls('coin', side, fresh && 'flip')}>
          <div className="coin-face heads">H</div>
          <div className="coin-face tails">T</div>
        </div>
      </div>
      <div className="fun-result">
        {flipping ? (
          'Flipping…'
        ) : (
          <>
            🪙 flipped <b>{side === 'heads' ? 'Heads' : 'Tails'}</b>
          </>
        )}
      </div>
      {again && !flipping && (
        <div className="fun-foot">
          <span />
          <button className="link small" onClick={again}>
            Flip again
          </button>
        </div>
      )}
    </div>
  );
}

function RevealAnswer({ answer }: { answer: string }) {
  const [open, setOpen] = useState(false);
  return open ? (
    <div className="trivia-answer">
      Answer: <b>{answer}</b>
    </div>
  ) : (
    <button className="link small trivia-reveal" onClick={() => setOpen(true)}>
      Show the answer
    </button>
  );
}

/** Under a bot reply that used Google Search: its sources, and Google's search suggestions. */
function SearchSources({ search }: { search: SearchInfo }) {
  return (
    <div className="search-info">
      {search.sources.length > 0 && (
        <div className="search-sources">
          <span className="search-label">
            <Globe size={13} /> Sources
          </span>
          {search.sources.map((s, i) => (
            <a key={s.uri} className="source-chip" href={s.uri} target="_blank" rel="noopener noreferrer" title={s.title}>
              <b>{i + 1}</b> {s.title}
            </a>
          ))}
        </div>
      )}
      {search.html && <SearchSuggestions html={search.html} />}
    </div>
  );
}

function SearchSuggestions({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    root.innerHTML = sanitizeSuggestions(html);
  }, [html]);
  return <div ref={ref} className="search-suggestions" />;
}

/** A poll or event, with buttons to vote / RSVP (one choice each). */
function VoteCard({ card, message: m, md, disabled }: { card: Poll | PulseEvent; message: UIMessage; md: MdContext; disabled: boolean }) {
  const me = useStore((s) => s.me)!;
  const users = useStore((s) => s.users);
  const choices = cardEmoji(card);
  const votes = (emoji: string) => m.reactions.find((r) => r.emoji === emoji)?.userIds ?? [];
  const pick = (emoji: string) => !disabled && vote(m.channelId, m.id, emoji, choices);

  if (card.kind === 'poll') {
    const total = new Set(choices.flatMap(votes)).size;
    const voted = choices.some((e) => votes(e).includes(me.id));
    const trivia = card.answer ? /^Trivia \((.+?)\): ([\s\S]+)$/.exec(card.question) : null;
    return (
      <div className={cls('vote-card', card.answer && 'trivia')}>
        <div className="vote-kind">
          <BarChart3 size={14} /> {card.answer ? `Trivia${trivia ? ` · ${trivia[1]}` : ''}` : 'Poll'}
        </div>
        <div className="vote-title">{trivia ? trivia[2] : card.question}</div>
        <div className="poll-options">
          {card.options.map((o) => {
            const ids = votes(o.emoji);
            const pct = total ? Math.round((ids.length / total) * 100) : 0;
            return (
              <button key={o.emoji} className={cls('poll-option', ids.includes(me.id) && 'mine')} onClick={() => pick(o.emoji)} disabled={disabled} data-tip={ids.length ? reactionTip(ids, users, me.id) : undefined}>
                <span className="poll-bar" style={{ width: `${voted ? pct : 0}%` }} />
                <span className="poll-emoji">{o.emoji}</span>
                <span className="poll-text">{o.text}</span>
                {voted && (
                  <span className="poll-count">
                    {ids.length} · {pct}%
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="vote-foot">
          {total} {total === 1 ? 'vote' : 'votes'} · {voted ? 'Click your answer again to take your vote back' : 'Pick one to see the results'}
        </div>
        {card.answer && <RevealAnswer answer={card.answer} />}
      </div>
    );
  }

  const going = votes('✅')
    .map((id) => users[id])
    .filter(Boolean);
  return (
    <div className="vote-card event">
      <div className="vote-kind">
        <CalendarDays size={14} /> Event
      </div>
      <div className="vote-title">{card.title}</div>
      <div className="event-meta">
        <Clock size={15} /> {card.when}
      </div>
      {card.where && (
        <div className="event-meta">
          <MapPin size={15} /> {card.where}
        </div>
      )}
      {card.details && <div className="event-details">{renderMarkdown(card.details, md)}</div>}
      <div className="rsvp-row">
        {RSVP.map((r) => {
          const ids = votes(r.emoji);
          return (
            <button key={r.emoji} className={cls('rsvp', ids.includes(me.id) && 'mine')} onClick={() => pick(r.emoji)} disabled={disabled} data-tip={ids.length ? reactionTip(ids, users, me.id) : undefined}>
              {r.emoji} {r.label} <b>{ids.length}</b>
            </button>
          );
        })}
      </div>
      {going.length > 0 && (
        <div className="event-going">
          {going.slice(0, 8).map((u) => (
            <Avatar key={u.id} user={u} size={22} />
          ))}
          <span>
            {going.length} going{going.some((u) => u.id === me.id) ? ', including you' : ''}
          </span>
        </div>
      )}
    </div>
  );
}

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

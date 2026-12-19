import { CirclePlus, FileText, Smile, X, Gem, ShieldCheck } from 'lucide-react';
import { gifSearchEnabled } from '../lib/gifs';
import { GifPicker } from './GifPicker';
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { backend } from '../api/backend';
import { COMMANDS, commandFits, type CommandInfo } from '../lib/commands';
import { replaceShortcodes } from '../lib/emoji';
import { renderMarkdown } from '../lib/markdown';
import { isBotChannel } from '../lib/pulseBot';
import { decideApproval } from '../state/pulse';
import { cls, formatBytes } from '../lib/format';
import { limitsFor, PREMIUM_NAME } from '../lib/premium';
import { isLila } from '../lib/lila';
import { notifyTyping, openModal, sendMessage, setReplyingTo } from '../state/actions';
import { channelLabel, toast, useStore } from '../state/store';
import type { Attachment, ID, User } from '../types';
import { EmojiPicker } from './EmojiPicker';
import { Avatar, Spinner } from './ui';

interface Upload {
  key: string;
  file: File;
  preview: string | null;
  status: 'uploading' | 'done' | 'error';
  attachment?: Attachment;
}

const drafts = new Map<ID, string>();

export function Composer({ channelId }: { channelId: ID }) {
  const ch = useStore((s) => s.channels[channelId]);
  const me = useStore((s) => s.me)!;
  const users = useStore((s) => s.users);
  const server = useStore((s) => (ch?.serverId ? s.servers[ch.serverId] : undefined));
  const replyId = useStore((s) => s.replyingTo[channelId] ?? null);
  const replyMsg = useStore((s) => (replyId ? s.messages[channelId]?.find((m) => m.id === replyId) : undefined));
  const typing = useStore((s) => s.typing[channelId]);
  const [text, setText] = useState(() => drafts.get(channelId) ?? '');
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [emoji, setEmoji] = useState<{ x: number; y: number } | null>(null);
  const [gif, setGif] = useState<{ x: number; y: number; q: string } | null>(null);
  const gifBtn = useRef<HTMLButtonElement>(null);
  // "/gif cats" opens the picker with that search.
  const gifAsk = useStore((s) => (s.gifSearch?.channelId === channelId ? s.gifSearch : null));
  useEffect(() => {
    if (!gifAsk) return;
    useStore.setState({ gifSearch: null });
    const r = gifBtn.current?.getBoundingClientRect();
    if (r) setGif({ x: r.right, y: r.top - 8, q: gifAsk.q });
  }, [gifAsk]);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [slashIdx, setSlashIdx] = useState(0);
  const approval = useStore((s) => (s.botApproval?.channelId === channelId ? s.botApproval : null));
  const [caret, setCaret] = useState(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const limits = limitsFor(me.premium, isLila(me));

  // Switch drafts when the channel changes.
  useEffect(() => {
    setText(drafts.get(channelId) ?? '');
    setUploads([]);
    ta.current?.focus();
  }, [channelId]);

  useEffect(() => {
    drafts.set(channelId, text);
  }, [channelId, text]);

  // Autosize. (On phones the chat can be hidden behind the list, where nothing has a size:
  // measure again once it shows.)
  const pane = useStore((s) => s.pane);
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    if (!el.offsetParent) return;
    el.style.height = `${Math.min(el.scrollHeight, window.innerHeight * 0.4)}px`;
  }, [text, pane]);

  // Files dropped onto the chat area
  useEffect(() => {
    const onFiles = (e: Event) => {
      const { channelId: target, files } = (e as CustomEvent<{ channelId: ID; files: File[] }>).detail;
      if (target === channelId) addFiles(files);
    };
    window.addEventListener('pulse:files', onFiles);
    return () => window.removeEventListener('pulse:files', onFiles);
  });

  // Focus when replying
  useEffect(() => {
    if (replyId) ta.current?.focus();
  }, [replyId]);

  const candidates = useMemo<User[]>(() => {
    const ids = server ? server.memberIds : (ch?.recipientIds ?? []);
    return ids.map((id) => users[id]).filter(Boolean);
  }, [server, ch, users]);

  const mentionQuery = useMemo(() => {
    const before = text.slice(0, caret);
    const m = /(^|\s)@([a-z0-9_.]{0,32})$/i.exec(before);
    return m ? m[2].toLowerCase() : null;
  }, [text, caret]);

  const mentionMatches = useMemo(() => {
    if (mentionQuery === null) return [];
    return candidates
      .filter((u) => u.username.startsWith(mentionQuery) || u.displayName.toLowerCase().startsWith(mentionQuery))
      .slice(0, 8);
  }, [mentionQuery, candidates]);

  useEffect(() => setMentionIdx(0), [mentionQuery]);

  // "/" at the start: suggest commands (server-only ones only inside a server).
  const slashQuery = /^\/([a-z]*)$/i.exec(text)?.[1].toLowerCase() ?? null;
  const slashMatches = useMemo(
    () => (slashQuery === null ? [] : COMMANDS.filter((c) => c.name.startsWith(slashQuery) && commandFits(c, { server: !!server, botChat: isBotChannel(channelId) }))),
    [slashQuery, server, channelId],
  );
  useEffect(() => setSlashIdx(0), [slashQuery]);
  useEffect(() => {
    document.querySelector('.command-row.active')?.scrollIntoView({ block: 'nearest' });
  }, [slashIdx]);

  // Re-render while someone is typing so the indicator expires on time.
  const [, tick] = useState(0);
  useEffect(() => {
    if (!typing || Object.keys(typing).length === 0) return;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [typing]);

  if (!ch) return null;

  function addFiles(files: File[]) {
    const room = 10 - uploads.length;
    if (files.length > room) toast('You can attach up to 10 files per message', 'error');
    for (const file of files.slice(0, Math.max(0, room))) {
      if (file.size > limits.maxUploadBytes) {
        toast(`${file.name} is too big. Your limit is ${formatBytes(limits.maxUploadBytes)}${me.premium === 'none' ? ` — ${PREMIUM_NAME} raises it` : ''}.`, 'error');
        continue;
      }
      const key = crypto.randomUUID();
      const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
      setUploads((u) => [...u, { key, file, preview, status: 'uploading' }]);
      backend
        .uploadFile(file, 'attachment')
        .then((attachment) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, status: 'done', attachment } : x))))
        .catch((err: Error) => {
          toast(err.message, 'error');
          setUploads((u) => u.filter((x) => x.key !== key));
        });
    }
  }

  const insertAtCaret = (insert: string, replaceFrom?: number) => {
    const el = ta.current;
    const start = replaceFrom ?? el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + insert + text.slice(end);
    setText(next);
    const pos = start + insert.length;
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(pos, pos);
      setCaret(pos);
    });
  };

  const pickCommand = (c: CommandInfo) => {
    const next = `/${c.name} `;
    setText(next);
    requestAnimationFrame(() => {
      ta.current?.focus();
      ta.current?.setSelectionRange(next.length, next.length);
      setCaret(next.length);
    });
  };

  const pickMention = (u: User) => {
    const before = text.slice(0, caret);
    const at = before.lastIndexOf('@');
    insertAtCaret(`@${u.username} `, at);
  };

  const submit = () => {
    if (uploads.some((u) => u.status === 'uploading')) {
      toast('Hang on, still uploading…');
      return;
    }
    const content = replaceShortcodes(text.trim());
    const attachments = uploads.filter((u) => u.attachment).map((u) => u.attachment!);
    if (!content && attachments.length === 0) return;
    if (content.length > limits.maxMessageLength) {
      toast(
        me.premium === 'none' && limits.maxMessageLength < 4000
          ? `Your message is over ${limits.maxMessageLength.toLocaleString()} characters. Get ${PREMIUM_NAME} to send up to 4,000.`
          : `Messages can be up to ${limits.maxMessageLength.toLocaleString()} characters.`,
        'error',
      );
      return;
    }
    uploads.forEach((u) => u.preview && URL.revokeObjectURL(u.preview));
    setUploads([]);
    setText('');
    drafts.delete(channelId);
    void sendMessage(channelId, content, attachments);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (slashMatches.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIdx((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + slashMatches.length) % slashMatches.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && slashMatches[slashIdx] && `/${slashMatches[slashIdx].name}` !== text.trim())) {
        e.preventDefault();
        pickCommand(slashMatches[slashIdx]);
        return;
      }
    }
    if (mentionMatches.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIdx((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + mentionMatches.length) % mentionMatches.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pickMention(mentionMatches[mentionIdx]);
        return;
      }
    }
    if (e.key === 'Escape' && replyId) {
      e.stopPropagation();
      setReplyingTo(channelId, null);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData.files);
    if (files.length) {
      e.preventDefault();
      addFiles(files);
    }
  };

  if (approval) {
    const md = { usersByName: new Map<string, User>() };
    return (
      <div className="composer-wrap">
        <div className="pulse-approval" role="alertdialog" aria-label={`${approval.botName} wants your approval`}>
          <div className="pa-head">
            <ShieldCheck size={16} /> {approval.botName} wants to do this. Nothing happens unless you approve.
          </div>
          <div className="pa-title">{renderMarkdown(approval.title, md)}</div>
          {approval.details.map((d, i) => (
            <div key={i} className="pa-detail">
              {renderMarkdown(d, md)}
            </div>
          ))}
          <div className="pa-actions">
            <button className="btn ghost" onClick={() => decideApproval(false)}>
              Deny
            </button>
            <button className="btn primary" onClick={() => decideApproval(true)}>
              Approve
            </button>
          </div>
        </div>
      </div>
    );
  }

  const placeholder = ch.type === 'dm' ? `Message @${channelLabel(ch, users, me.id)}` : `Message #${ch.name}`;
  const over = text.length - limits.maxMessageLength;
  const typers = Object.entries(typing ?? {})
    .filter(([uid, until]) => until > Date.now() && uid !== me.id)
    .map(([uid]) => users[uid]?.displayName ?? 'Someone');

  return (
    <div className="composer-wrap">
      {slashMatches.length > 0 && (
        <div className="autocomplete">
          <h5>Commands</h5>
          {slashMatches.map((c, i) => (
            <div key={c.name} className={cls('autocomplete-row', 'command-row', i === slashIdx && 'active')} onMouseDown={(e) => (e.preventDefault(), pickCommand(c))} onMouseEnter={() => setSlashIdx(i)}>
              <b>/{c.name}</b>
              <small>{c.description}</small>
            </div>
          ))}
        </div>
      )}
      {mentionMatches.length > 0 && (
        <div className="autocomplete">
          <h5>Members matching @{mentionQuery}</h5>
          {mentionMatches.map((u, i) => (
            <div key={u.id} className={cls('autocomplete-row', i === mentionIdx && 'active')} onMouseDown={(e) => (e.preventDefault(), pickMention(u))} onMouseEnter={() => setMentionIdx(i)}>
              <Avatar user={u} size={24} />
              <span>{u.displayName}</span>
              <small>{u.username}</small>
            </div>
          ))}
        </div>
      )}
      {replyId && (
        <div className="reply-bar">
          <span>
            Replying to <b>{replyMsg ? (users[replyMsg.authorId]?.displayName ?? 'someone') : 'a message'}</b>
          </span>
          <button className="icon-btn" onClick={() => setReplyingTo(channelId, null)} aria-label="Cancel reply">
            <X size={16} />
          </button>
        </div>
      )}
      <div className={cls('composer', replyId && 'with-reply')}>
        {uploads.length > 0 && (
          <div className="upload-tray">
            {uploads.map((u) => (
              <div key={u.key} className={cls('upload', u.status)}>
                {u.preview ? <img src={u.preview} alt="" /> : <FileText size={40} />}
                <span className="truncate">{u.file.name}</span>
                {u.status === 'uploading' && (
                  <span className="upload-spin">
                    <Spinner size={18} />
                  </span>
                )}
                <button
                  className="upload-remove"
                  aria-label="Remove attachment"
                  onClick={() => {
                    if (u.preview) URL.revokeObjectURL(u.preview);
                    setUploads((all) => all.filter((x) => x.key !== u.key));
                  }}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="composer-row">
          <button className="composer-btn" aria-label="Upload a file" data-tip="Upload a file" onClick={() => fileInput.current?.click()}>
            <CirclePlus size={22} />
          </button>
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              addFiles(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
          <textarea
            ref={ta}
            rows={1}
            value={text}
            placeholder={placeholder}
            onChange={(e) => {
              setText(e.target.value);
              setCaret(e.target.selectionStart);
              if (e.target.value.trim()) notifyTyping(channelId);
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
          />
          {gifSearchEnabled() && (
            <button
              ref={gifBtn}
              className="composer-btn gif-btn"
              aria-label="GIFs"
              data-tip="GIFs"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setGif({ x: r.right, y: r.top - 8, q: '' });
              }}
            >
              GIF
            </button>
          )}
          <button
            className="composer-btn"
            aria-label="Emoji"
            data-tip="Emoji"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setEmoji({ x: r.right, y: r.top - 8 });
            }}
          >
            <Smile size={22} />
          </button>
        </div>
        {over > -200 && (
          <div className={cls('char-count', over > 0 && 'over')}>
            {limits.maxMessageLength - text.length}
            {over > 0 && me.premium === 'none' && (
              <button className="link" onClick={() => openModal({ kind: 'settings', tab: 'premium' })}>
                <Gem size={12} /> {PREMIUM_NAME} = 4,000
              </button>
            )}
          </div>
        )}
      </div>
      <div className="typing-line">
        {typers.length > 0 && (
          <>
            <span className="typing-dots">
              <i />
              <i />
              <i />
            </span>
            <span>
              {typers.length === 1 ? (
                <>
                  <b>{typers[0]}</b> is typing…
                </>
              ) : typers.length <= 3 ? (
                <>
                  <b>{typers.slice(0, -1).join(', ')}</b> and <b>{typers[typers.length - 1]}</b> are typing…
                </>
              ) : (
                'Several people are typing…'
              )}
            </span>
          </>
        )}
      </div>
      {gif && (
        <GifPicker
          x={gif.x}
          y={gif.y}
          initial={gif.q}
          onClose={() => setGif(null)}
          onPick={(g) => {
            setGif(null);
            void sendMessage(channelId, g.url);
          }}
        />
      )}
      {emoji && (
        <EmojiPicker
          x={emoji.x}
          y={emoji.y}
          align="above"
          onClose={() => setEmoji(null)}
          onPick={(e) => {
            insertAtCaret(e);
          }}
        />
      )}
    </div>
  );
}

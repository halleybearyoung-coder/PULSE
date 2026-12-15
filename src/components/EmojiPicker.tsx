import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { EMOJI_CATEGORIES, emojiName, pushRecentEmoji, recentEmoji, searchEmoji } from '../lib/emoji';
import { Popover } from './ui';

export function EmojiPicker({ x, y, onPick, onClose, align = 'above' }: { x: number; y: number; onPick: (e: string) => void; onClose: () => void; align?: 'start' | 'end' | 'above' }) {
  const [q, setQ] = useState('');
  const [hover, setHover] = useState<string | null>(null);
  const recent = useMemo(() => recentEmoji(), []);
  const results = q.trim() ? searchEmoji(q.trim()) : null;

  const pick = (e: string) => {
    pushRecentEmoji(e);
    onPick(e);
  };

  const grid = (list: string[]) => (
    <div className="emoji-grid">
      {list.map((e, i) => (
        <button key={e + i} className="emoji-cell" onClick={() => pick(e)} onMouseEnter={() => setHover(e)}>
          {e}
        </button>
      ))}
    </div>
  );

  return (
    <Popover x={x} y={y} onClose={onClose} className="emoji-picker" align={align}>
      <div className="emoji-search">
        <Search size={14} />
        <input autoFocus placeholder="Search emoji (e.g. fire, joy, heart)" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="emoji-scroll">
        {results ? (
          results.length ? (
            grid(results)
          ) : (
            <p className="empty-hint">No emoji match “{q}”</p>
          )
        ) : (
          <>
            {recent.length > 0 && (
              <>
                <h5>Frequently Used</h5>
                {grid(recent)}
              </>
            )}
            {EMOJI_CATEGORIES.map((c) => (
              <div key={c.name}>
                <h5>{c.name}</h5>
                {grid(c.emoji)}
              </div>
            ))}
          </>
        )}
      </div>
      <div className="emoji-foot">
        {hover ? (
          <>
            <span className="emoji-preview">{hover}</span>
            <span>{emojiName(hover) ? `:${emojiName(hover)}:` : ''}</span>
          </>
        ) : (
          <span className="muted">Pick an emoji…</span>
        )}
      </div>
    </Popover>
  );
}

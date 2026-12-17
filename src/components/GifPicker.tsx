import { Loader2, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { searchGifs, type Gif } from '../lib/gifs';
import { useStore } from '../state/store';
import { Popover } from './ui';

/** Search KLIPY and pick a GIF. Trending GIFs show before you type. */
export function GifPicker({ x, y, initial = '', onPick, onClose }: { x: number; y: number; initial?: string; onPick: (g: Gif) => void; onClose: () => void }) {
  const uid = useStore((s) => s.me?.id ?? 'anon');
  const [q, setQ] = useState(initial);
  const [gifs, setGifs] = useState<Gif[]>([]);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = async (query: string, p: number) => {
    const mine = ++seq.current;
    setBusy(true);
    setError(null);
    try {
      const r = await searchGifs(query, uid, p);
      if (mine !== seq.current) return;
      setGifs((old) => (p === 1 ? r.gifs : [...old, ...r.gifs]));
      setMore(r.more);
      setPage(p);
    } catch (err) {
      if (mine === seq.current) setError((err as Error).message);
    } finally {
      if (mine === seq.current) setBusy(false);
    }
  };

  // Search as you type (after a short pause).
  useEffect(() => {
    const t = setTimeout(() => void load(q, 1), q ? 350 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <Popover x={x} y={y} onClose={onClose} className="gif-picker" align="above">
      <div className="emoji-search">
        <Search size={14} />
        <input autoFocus placeholder="Search KLIPY" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search KLIPY for GIFs" />
      </div>
      <div
        className="gif-scroll"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (more && !busy && el.scrollTop + el.clientHeight > el.scrollHeight - 200) void load(q, page + 1);
        }}
      >
        {error && <div className="gif-empty">{error}</div>}
        {!error && !busy && gifs.length === 0 && <div className="gif-empty">No GIFs found{q ? ` for "${q}"` : ''}.</div>}
        <div className="gif-grid">
          {gifs.map((g) => (
            <button key={g.id} className="gif-cell" title={g.title} onClick={() => onPick(g)} style={{ aspectRatio: `${g.width || 1} / ${g.height || 1}` }}>
              <img src={g.preview} alt={g.title} loading="lazy" />
            </button>
          ))}
        </div>
        {busy && (
          <div className="gif-empty">
            <Loader2 size={18} className="spin" />
          </div>
        )}
      </div>
      <div className="gif-foot">Powered by KLIPY</div>
    </Popover>
  );
}

/**
 * GIFs. Search comes from KLIPY (Tenor's API shut down in June 2026); it needs a free key from
 * partner.klipy.com in VITE_KLIPY_KEY. KLIPY's rules: requests go straight from the browser,
 * media URLs are used exactly as returned, results keep their order, and the search box says
 * "Search KLIPY".
 *
 * GIF links from known GIF sites show as animated pictures in chat. Links to other sites stay
 * plain links, so opening a chat never loads pictures from places nobody chose.
 */
const KEY = (import.meta.env.VITE_KLIPY_KEY as string | undefined)?.trim() ?? '';
const API = 'https://api.klipy.com/api/v1';

export const gifSearchEnabled = () => !!KEY;

export interface Gif {
  id: string;
  title: string;
  /** What gets posted (and shown in chat). */
  url: string;
  /** Smaller, for the picker grid. */
  preview: string;
  width: number;
  height: number;
}

interface KlipyFile {
  url: string;
  width: number;
  height: number;
}
type KlipySizes = Partial<Record<'hd' | 'md' | 'sm' | 'xs', Partial<Record<'gif' | 'webp' | 'mp4' | 'jpg', KlipyFile>>>>;
interface KlipyItem {
  id: number | string;
  title?: string;
  type: string;
  file?: KlipySizes;
}

let customer: string | null = null;
/** KLIPY wants a steady id per person; this is a hash of the account id, not the id itself. */
async function customerId(uid: string): Promise<string> {
  if (customer) return customer;
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`pulse-gif:${uid}`)));
  customer = [...bytes.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return customer;
}

function toGif(item: KlipyItem): Gif | null {
  if (item.type === 'ad' || !item.file) return null;
  const main = item.file.md?.gif ?? item.file.sm?.gif ?? item.file.hd?.gif;
  const small = item.file.sm?.gif ?? item.file.xs?.gif ?? main;
  if (!main?.url || !small?.url) return null;
  return { id: String(item.id), title: item.title ?? 'GIF', url: main.url, preview: small.url, width: main.width, height: main.height };
}

/** Trending GIFs when `q` is empty. */
export async function searchGifs(q: string, uid: string, page = 1): Promise<{ gifs: Gif[]; more: boolean }> {
  if (!KEY) throw new Error('GIF search is not set up.');
  const params = new URLSearchParams({
    page: String(page),
    per_page: '24',
    customer_id: await customerId(uid),
    content_filter: 'medium',
    format_filter: 'gif',
    locale: (navigator.language.split('-')[1] ?? 'us').toLowerCase(),
  });
  if (q.trim()) params.set('q', q.trim().slice(0, 100));
  const res = await fetch(`${API}/${encodeURIComponent(KEY)}/gifs/${q.trim() ? 'search' : 'trending'}?${params}`);
  const body = (await res.json().catch(() => null)) as { result?: boolean; data?: { data?: KlipyItem[]; has_next?: boolean } } | null;
  if (!res.ok || !body?.result) throw new Error(res.status === 429 ? 'Too many GIF searches right now. Try again in a minute.' : "Couldn't load GIFs.");
  return { gifs: (body.data?.data ?? []).map(toGif).filter((g): g is Gif => !!g), more: !!body.data?.has_next };
}

const GIF_HOSTS = /(^|\.)(klipy\.com|klipy\.co|giphy\.com|tenor\.com|imgur\.com)$/i;

/** A link that should show as a picture: an image or GIF file on a known GIF site. */
export function embeddableGif(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && GIF_HOSTS.test(u.hostname) && /\.(gif|webp|png|jpe?g|mp4)$/i.test(u.pathname);
  } catch {
    return false;
  }
}

const URLS = /https:\/\/[^\s<]+[^\s<.,:;"')\]!?]/g;
export const gifLinks = (text: string) => (text.match(URLS) ?? []).filter(embeddableGif).slice(0, 4);

/** The whole message is just one GIF link (then the link text is hidden). */
export const isOnlyGif = (text: string) => {
  const t = text.trim();
  return !/\s/.test(t) && embeddableGif(t);
};

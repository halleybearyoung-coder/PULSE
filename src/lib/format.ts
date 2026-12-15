export function cls(...parts: (string | false | null | undefined | 0)[]): string {
  return parts.filter(Boolean).join(' ');
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dateFmt = new Intl.DateTimeFormat(undefined, { month: '2-digit', day: '2-digit', year: 'numeric' });
const longDateFmt = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
const shortDateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export function sameDay(a: number, b: number) {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

export function formatTime(ts: number) {
  return timeFmt.format(ts);
}

/** "Today at 3:42 PM", "Yesterday at 9:01 AM", "12/01/2026 4:00 PM" */
export function formatStamp(ts: number) {
  const now = Date.now();
  if (sameDay(ts, now)) return `Today at ${timeFmt.format(ts)}`;
  if (sameDay(ts, now - 86_400_000)) return `Yesterday at ${timeFmt.format(ts)}`;
  return `${dateFmt.format(ts)} ${timeFmt.format(ts)}`;
}

export function formatDay(ts: number) {
  return longDateFmt.format(ts);
}

export function formatShortDate(ts: number) {
  return shortDateFmt.format(ts);
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function formatDuration(ms: number) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

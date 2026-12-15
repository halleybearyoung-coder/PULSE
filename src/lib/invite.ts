/** Accepts a bare code, a ?invite= link, or an /invite/<code> link. */
export function parseInviteCode(raw: string): string {
  const text = raw.trim();
  try {
    const url = new URL(text);
    const q = url.searchParams.get('invite');
    if (q) return q.toLowerCase();
    return (url.pathname.split('/').filter(Boolean).pop() ?? '').toLowerCase();
  } catch {
    return (text.split('/').filter(Boolean).pop() ?? '').replace(/^\?invite=/, '').toLowerCase();
  }
}

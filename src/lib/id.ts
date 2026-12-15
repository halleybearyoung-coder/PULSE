export function newId(): string {
  return crypto.randomUUID();
}

/** Short, readable invite codes like "k7q2mx9a". */
export function inviteCode(len = 8): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

/** Stable colour for things without an image (server icons, default avatars). */
export function colorFor(seed: string): string {
  const palette = ['#ff4d6d', '#ff8a4c', '#f6b73c', '#2fd27a', '#22c3a6', '#4dc3ff', '#6b8cff', '#a259ff', '#e45bd0'];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/** Codes from the developer generator: letters and digits, no look-alikes (0/O, 1/I/L). */
export function accessCode(len = 10): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

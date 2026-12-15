/**
 * The developer password is never stored as text: only a salted PBKDF2-SHA-256 hash,
 * so even someone who could read the database can't see it.
 */
/** sessionStorage key: developer panel unlocked in this tab (via Settings or CARL BOT). */
export const DEV_UNLOCK_KEY = 'pulse.devUnlocked';

const ITERATIONS = 250_000;

const toHex = (buf: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex: string) => new Uint8Array(hex.match(/../g)!.map((h) => parseInt(h, 16)));

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256);
  return toHex(bits);
}

export async function hashDevPassword(password: string): Promise<{ devSalt: string; devHash: string; devIter: number }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { devSalt: toHex(salt), devHash: await derive(password, salt, ITERATIONS), devIter: ITERATIONS };
}

export async function verifyDevPassword(password: string, stored: { devSalt: string; devHash: string; devIter: number }): Promise<boolean> {
  const hash = await derive(password, fromHex(stored.devSalt), stored.devIter);
  // constant-time-ish compare
  let diff = hash.length ^ stored.devHash.length;
  for (let i = 0; i < Math.min(hash.length, stored.devHash.length); i++) diff |= hash.charCodeAt(i) ^ stored.devHash.charCodeAt(i);
  return diff === 0;
}

/**
 * Passkeys: every account gets 20 random letters and numbers that work instead of the password.
 *
 * Pulse has no server of its own, so a passkey signs you in by unlocking your password:
 * - passkeyLogins/{sha256(passkey)} holds your email and your password, locked (AES-GCM) with a
 *   key made from the passkey (PBKDF2). Without the passkey you can't find the doc or open it.
 * - userPrivate/{uid}/secrets/passkey holds the passkey itself, readable only by you.
 */

// No 0/O, 1/I/L, so it's easy to read and type. 31 symbols × 20 ≈ 99 bits.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const PASSKEY_LENGTH = 20;

export interface SealedPassword {
  salt: string;
  iv: string;
  ct: string;
}

export function makePasskey(): string {
  let out = '';
  const max = 256 - (256 % ALPHABET.length); // unbiased
  while (out.length < PASSKEY_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(32))) {
      if (b < max && out.length < PASSKEY_LENGTH) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

/** What people type: any case, with or without dashes and spaces. */
export function normalizePasskey(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** ABCDE-FGHJK-MNPQR-STUVW */
export function formatPasskey(passkey: string): string {
  return passkey.match(/.{1,5}/g)?.join('-') ?? passkey;
}

/** The passkeyLogins doc id. */
export async function passkeyLoginId(passkey: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`pulse-passkey-login:${passkey}`));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyFor(passkey: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passkey), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: 200_000 },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function sealPassword(passkey: string, password: string): Promise<SealedPassword> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFor(passkey, salt);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(password)));
  return { salt: b64(salt), iv: b64(iv), ct: b64(ct) };
}

/** Throws if the passkey is wrong. */
export async function openPassword(passkey: string, sealed: SealedPassword): Promise<string> {
  const key = await keyFor(passkey, unb64(sealed.salt));
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(sealed.iv) as BufferSource }, key, unb64(sealed.ct) as BufferSource);
  return new TextDecoder().decode(plain);
}

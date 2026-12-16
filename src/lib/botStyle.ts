/**
 * House rules for the bots' writing. No emojis unless you ask for them: the prompts say so, and
 * this filter backs it up, because models slip emojis in anyway.
 */

/** Added to every bot's instructions. */
export const NO_EMOJI_RULE =
  'Never use emojis or emoticons in anything you write (replies, messages you send for the person, polls, names), unless the person asks you to use emojis.';

const EMOJI = /(?:[#*0-9]️?⃣|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:️|[\u{1F3FB}-\u{1F3FF}]|‍\p{Extended_Pictographic}️?)*)/gu;
// Letter-like symbols such as © and ™ count as pictographic, but they aren't emojis.
const KEEP = new Set(['©', '®', '™', '‼', '↔', '↕', '↩', '↪', '▶', '◀', '⌨']);

/** Did they ask for emojis? */
export function askedForEmoji(text: string): boolean {
  return /\bemoji|\bemoticon|\bemote|\bsmiley/i.test(text);
}

/** Removes emojis (and the space they leave behind). Code is left alone. */
export function stripEmoji(text: string): string {
  const code: string[] = [];
  const hidden = text.replace(/```[\s\S]*?```|`[^`\n]*`/g, (m) => `\u0000${code.push(m) - 1}\u0000`);
  return hidden
    .replace(new RegExp(` ?(?:${EMOJI.source})`, 'gu'), (m) => (KEEP.has(m.trim()) ? m : ''))
    .replace(/^ (?=\S)/gm, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\u0000(\d+)\u0000/g, (_, n: string) => code[Number(n)])
    .trim();
}

/** The bot's reply as it should be posted. `asked` = the person's latest message. */
export function botText(reply: string, asked: string): string {
  return askedForEmoji(asked) ? reply.trim() : stripEmoji(reply);
}

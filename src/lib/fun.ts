/**
 * The fun slash commands. Each one turns what you typed into the message it posts (as you).
 * Dice rolls and coin flips have fixed formats so the chat can show them as animated cards.
 */
import { formatPoll } from './polls';

export const MAX_SIDES = 50;
export const MAX_DICE = 10;

/** A fair random whole number from 1 to n. */
export function rand(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const a = new Uint32Array(1);
  do crypto.getRandomValues(a);
  while (a[0] >= limit);
  return (a[0] % n) + 1;
}
const pick = <T,>(list: readonly T[]) => list[rand(list.length) - 1];

// ── dice and coins ────────────────────────────────────

export interface Roll {
  sides: number;
  rolls: number[];
  total: number;
}

/** "", "20", "d20", "2d6", "3 d 12" → count and sides. Throws with a friendly message. */
export function parseDice(rest: string): { count: number; sides: number } {
  const t = rest.replace(/\s+/g, '').toLowerCase();
  const m = /^(?:(\d{1,3})?d)?(\d{1,4})?$/.exec(t);
  if (!m) throw new Error('Say how many sides, like **/roll 20**, or how many dice, like **/roll 2d6**.');
  const count = Number(m[1] || 1);
  const sides = Number(m[2] || 6);
  if (sides < 2 || sides > MAX_SIDES) throw new Error(`Dice can have 2 to ${MAX_SIDES} sides.`);
  if (count < 1 || count > MAX_DICE) throw new Error(`You can roll 1 to ${MAX_DICE} dice at once.`);
  return { count, sides };
}

export function rollText(count: number, sides: number): string {
  const rolls = Array.from({ length: count }, () => rand(sides));
  const total = rolls.reduce((a, b) => a + b, 0);
  return count > 1 ? `🎲 rolled **${total}** (${count}d${sides}: ${rolls.join(' + ')})` : `🎲 rolled **${total}** (d${sides})`;
}

export function parseRoll(content: string): Roll | null {
  // "(d20)" now; "(1 to 20)" in older messages.
  const one = /^🎲 rolled \*\*(\d+)\*\* \((?:d(\d+)|1 to (\d+))\)$/.exec(content);
  if (one) {
    const n = Number(one[1]);
    return { sides: Number(one[2] ?? one[3]), rolls: [n], total: n };
  }
  const many = /^🎲 rolled \*\*(\d+)\*\* \((\d+)d(\d+): ([\d +]+)\)$/.exec(content);
  if (!many) return null;
  const rolls = many[4].split('+').map((x) => Number(x.trim()));
  if (rolls.length !== Number(many[2]) || rolls.some((x) => !x)) return null;
  return { sides: Number(many[3]), rolls, total: Number(many[1]) };
}

export const flipText = () => `🪙 flipped a coin: **${rand(2) === 1 ? 'Heads' : 'Tails'}**`;

export function parseFlip(content: string): 'heads' | 'tails' | null {
  const m = /^🪙 flipped a coin: \*\*(Heads|Tails)\*\*$/.exec(content);
  return m ? (m[1].toLowerCase() as 'heads' | 'tails') : null;
}

// ── the rest ──────────────────────────────────────────

const EIGHT_BALL = [
  'Yes, definitely.', 'Absolutely.', 'All signs say yes.', 'Most likely.', 'Looking good.', 'You can count on it.', 'Yes.',
  'Ask again later.', 'Hard to say right now.', 'Concentrate and ask again.', 'Better not tell you yet.', 'The future is foggy.',
  'Don\'t count on it.', 'No.', 'Very doubtful.', 'My sources say no.', 'Not a chance.', 'Outlook not so good.',
];

export function eightBall(question: string): string {
  if (!question.trim()) throw new Error('Ask a yes-or-no question, like **/8ball will it snow tomorrow?**');
  return `🎱 *${question.trim().slice(0, 200)}*\n**${pick(EIGHT_BALL)}**`;
}

export function choose(rest: string): string {
  const options = rest
    .split(/\s*\|\s*|\s*,\s*|\s+or\s+/i)
    .map((o) => o.trim())
    .filter(Boolean);
  if (options.length < 2) throw new Error('Give at least 2 choices, like **/choose pizza | tacos | sushi**.');
  return `🤔 picked **${pick(options).slice(0, 100)}** (from ${options.map((o) => o.slice(0, 40)).join(', ')})`;
}

const RPS = { rock: '✊', paper: '✋', scissors: '✌️' } as const;
type Hand = keyof typeof RPS;
export function rockPaperScissors(rest: string): string {
  const mine = (Object.keys(RPS) as Hand[]).find((h) => h.startsWith(rest.trim().toLowerCase().slice(0, 1)) && rest.trim());
  if (!mine) throw new Error('Pick one: **/rps rock**, **/rps paper** or **/rps scissors**.');
  const theirs = pick(Object.keys(RPS) as Hand[]);
  const beats: Record<Hand, Hand> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
  const result = mine === theirs ? "It's a tie" : beats[mine] === theirs ? 'I win' : 'Pulse wins';
  return `${RPS[mine]} ${mine} vs ${RPS[theirs]} ${theirs} (Pulse): **${result}!**`;
}

/** The same thing always gets the same score. */
function score(text: string, max: number): number {
  let h = 2166136261;
  for (const ch of text.toLowerCase().trim()) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  return (h >>> 0) % (max + 1);
}

export function rate(thing: string): string {
  if (!thing.trim()) throw new Error('Rate what? Like **/rate pineapple pizza**.');
  return `⭐ rates **${thing.trim().slice(0, 100)}** a **${score(thing, 10)}/10**`;
}

export function ship(rest: string): string {
  const [a, b] = rest.split(/\s*(?:\+|&|\band\b|\bx\b|,|\|)\s*|\s+/).filter(Boolean);
  if (!a || !b) throw new Error('Name two, like **/ship @sam @alex**.');
  const pct = score([a, b].map((x) => x.toLowerCase()).sort().join('+'), 100);
  const bar = '█'.repeat(Math.round(pct / 10)) + '░'.repeat(10 - Math.round(pct / 10));
  return `💞 ${a} + ${b}: **${pct}%** ${bar}`;
}

export function action(kind: 'hug' | 'highfive' | 'wave', rest: string): string {
  const who = rest.trim().split(/\s+/)[0] ?? '';
  const icon = { hug: '🤗', highfive: '🙌', wave: '👋' }[kind];
  const verb = { hug: 'hugs', highfive: 'high-fives', wave: 'waves at' }[kind];
  if (!who) {
    if (kind === 'wave') return `${icon} waves`;
    throw new Error(`Who? Like **/${kind} @username**.`);
  }
  return `${icon} ${verb} ${who}`;
}

export const SHRUG = '¯\\\\\\_(ツ)\\_/¯';
export const TABLEFLIP = '(╯°□°)╯︵ ┻━┻';
export const UNFLIP = '┬─┬ノ( º _ ºノ)';
export const LENNY = '( ͡° ͜ʖ ͡°)';

export const withFace = (rest: string, face: string) => (rest.trim() ? `${rest.trim()} ${face}` : face);

export function mock(rest: string): string {
  if (!rest.trim()) throw new Error('Mock what? Like **/mock i am very serious**.');
  let up = false;
  return rest.replace(/\p{L}/gu, (ch) => ((up = !up) ? ch.toLowerCase() : ch.toUpperCase()));
}

export function clap(rest: string): string {
  const words = rest.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) throw new Error('Give a few words, like **/clap this is the way**.');
  return words.join(' 👏 ');
}

export function spoiler(rest: string): string {
  if (!rest.trim()) throw new Error('Hide what? Like **/spoiler the ending was a dream**.');
  return `||${rest.trim().replace(/\|\|/g, '|')}||`;
}

export function me(rest: string): string {
  if (!rest.trim()) throw new Error('Do what? Like **/me does a little dance**.');
  return `*${rest.trim().replace(/\*/g, '')}*`;
}

const JOKES = [
  ['Why did the scarecrow win an award?', 'Because he was outstanding in his field.'],
  ["Why don't skeletons fight each other?", "They don't have the guts."],
  ['What do you call a fake noodle?', 'An impasta.'],
  ['Why did the math book look sad?', 'It had too many problems.'],
  ['What do you call a bear with no teeth?', 'A gummy bear.'],
  ["Why can't you trust an atom?", 'They make up everything.'],
  ['What did the ocean say to the beach?', 'Nothing, it just waved.'],
  ['Why did the bicycle fall over?', 'It was two tired.'],
  ['What do you call cheese that isn\'t yours?', 'Nacho cheese.'],
  ['Why did the computer go to the doctor?', 'It had a virus.'],
  ['How does a penguin build its house?', 'Igloos it together.'],
  ['Why are ghosts bad liars?', 'You can see right through them.'],
  ['What do you call a sleeping dinosaur?', 'A dino-snore.'],
  ['Why did the cookie go to the nurse?', 'It felt crummy.'],
  ['What has ears but can\'t hear?', 'A cornfield.'],
  ['Why do bees have sticky hair?', 'They use honeycombs.'],
  ['What did one wall say to the other?', "I'll meet you at the corner."],
  ['Why was the broom late?', 'It over-swept.'],
  ['What do you call a dog magician?', 'A labracadabrador.'],
  ['Why did the gamer bring a ladder?', 'To reach the next level.'],
  ['What kind of music do planets like?', 'Neptunes.'],
  ['Why did the student eat their homework?', 'The teacher said it was a piece of cake.'],
  ['What do you call a fish wearing a bowtie?', 'Sofishticated.'],
  ['Why did the phone wear glasses?', 'It lost its contacts.'],
  ['What did the grape do when it got stepped on?', 'It let out a little wine.'],
] as const;

export function joke(): string {
  const [q, a] = pick(JOKES);
  return `😂 ${q}\n||${a}||`;
}

/** A multiple-choice question from Open Trivia DB, posted as a poll with the answer hidden. */
export async function trivia(): Promise<string> {
  const res = await fetch('https://opentdb.com/api.php?amount=1&type=multiple&encode=url3986');
  const body = (await res.json().catch(() => null)) as { response_code?: number; results?: { category: string; question: string; correct_answer: string; incorrect_answers: string[] }[] } | null;
  const q = body?.results?.[0];
  if (!res.ok || !q) throw new Error("Couldn't get a trivia question right now. Try again in a few seconds.");
  const d = (s: string) => decodeURIComponent(s);
  const options = [...q.incorrect_answers.map(d), d(q.correct_answer)];
  for (let i = options.length - 1; i > 0; i--) {
    const j = rand(i + 1) - 1;
    [options[i], options[j]] = [options[j], options[i]];
  }
  return formatPoll(`Trivia (${d(q.category)}): ${d(q.question)}`, options, d(q.correct_answer));
}

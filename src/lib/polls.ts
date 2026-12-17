/**
 * Polls and events are ordinary messages in a fixed format, so they work everywhere a message
 * does (and read fine in notifications). Votes and RSVPs are reactions. The chat shows them as
 * cards with buttons; see PollCard in MessageItem.
 *
 *   📊 **Poll: Pizza or tacos?**        📅 **Event: Movie night**
 *   1️⃣ Pizza                            🕗 Friday at 8pm
 *   2️⃣ Tacos                            📍 General voice
 *                                        Bring snacks
 *                                        ✅ Going · 🤔 Maybe · ❌ Can't go
 */

export const NUMBER_EMOJI = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
export const RSVP = [
  { emoji: '✅', label: 'Going' },
  { emoji: '🤔', label: 'Maybe' },
  { emoji: '❌', label: "Can't go" },
] as const;
const RSVP_LINE = RSVP.map((r) => `${r.emoji} ${r.label}`).join(' · ');

export interface Poll {
  kind: 'poll';
  question: string;
  options: { emoji: string; text: string }[];
  /** Trivia: the right answer, hidden until someone reveals it. */
  answer?: string;
}
export interface PulseEvent {
  kind: 'event';
  title: string;
  when: string;
  where: string;
  details: string;
}

const oneLine = (s: string, max: number) => s.replace(/\s+/g, ' ').replace(/\*\*/g, '').trim().slice(0, max);

export function formatPoll(question: string, options: string[], answer?: string): string {
  const q = oneLine(question, 200);
  const opts = options.map((o) => oneLine(o, 80)).filter(Boolean);
  if (!q) throw new Error('Give the poll a question.');
  if (opts.length < 2) throw new Error('A poll needs at least 2 options.');
  if (opts.length > NUMBER_EMOJI.length) throw new Error(`A poll can have at most ${NUMBER_EMOJI.length} options.`);
  return [`📊 **Poll: ${q}**`, ...opts.map((o, i) => `${NUMBER_EMOJI[i]} ${o}`), ...(answer ? [`||Answer: ${oneLine(answer, 80).replace(/\|/g, '/')}||`] : [])].join('\n');
}

export function formatEvent(input: { title: string; when: string; where?: string; details?: string }): string {
  const title = oneLine(input.title, 120);
  const when = oneLine(input.when, 120);
  if (!title) throw new Error('Give the event a name.');
  if (!when) throw new Error('Say when the event is.');
  const where = oneLine(input.where ?? '', 120);
  const details = (input.details ?? '').trim().slice(0, 500);
  return [`📅 **Event: ${title}**`, `🕗 ${when}`, ...(where ? [`📍 ${where}`] : []), ...(details ? [details] : []), RSVP_LINE].join('\n');
}

export function parsePoll(content: string): Poll | null {
  const lines = content.split('\n');
  const head = /^📊 \*\*Poll: (.+)\*\*$/.exec(lines[0] ?? '');
  if (!head) return null;
  const options: Poll['options'] = [];
  const answer = /^\|\|Answer: (.+)\|\|$/.exec(lines[lines.length - 1] ?? '')?.[1];
  for (const line of lines.slice(1, answer ? -1 : undefined)) {
    const i = options.length;
    if (i >= NUMBER_EMOJI.length || !line.startsWith(`${NUMBER_EMOJI[i]} `)) return null;
    options.push({ emoji: NUMBER_EMOJI[i], text: line.slice(NUMBER_EMOJI[i].length + 1).trim() });
  }
  return options.length >= 2 ? { kind: 'poll', question: head[1], options, ...(answer && { answer }) } : null;
}

export function parseEvent(content: string): PulseEvent | null {
  const lines = content.split('\n');
  const head = /^📅 \*\*Event: (.+)\*\*$/.exec(lines[0] ?? '');
  if (!head || !lines[1]?.startsWith('🕗 ') || lines[lines.length - 1] !== RSVP_LINE) return null;
  const rest = lines.slice(2, -1);
  const where = rest[0]?.startsWith('📍 ') ? rest.shift()!.slice(3).trim() : '';
  return { kind: 'event', title: head[1], when: lines[1].slice(3).trim(), where, details: rest.join('\n').trim() };
}

/** The emoji that count as votes / RSVPs for this card. */
export function cardEmoji(card: Poll | PulseEvent): string[] {
  return card.kind === 'poll' ? card.options.map((o) => o.emoji) : RSVP.map((r) => r.emoji);
}

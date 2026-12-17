/** Slash commands. Typed in the message box; never sent as messages. */
export interface CommandInfo {
  name: string;
  usage: string;
  description: string;
  /** "server": only in a server's text channel. "chat": servers and direct messages (not bot chats). */
  where: 'anywhere' | 'server' | 'chat';
}

export const COMMANDS: CommandInfo[] = [
  { name: 'help', usage: '/help', description: 'Show every command', where: 'anywhere' },
  { name: 'gif', usage: '/gif cats', description: 'Search for a GIF to send', where: 'chat' },
  { name: 'poll', usage: '/poll Question? | option | option', description: 'Start a poll everyone can vote in', where: 'chat' },
  { name: 'event', usage: '/event Name | when | where', description: "Plan something: people answer Going, Maybe or Can't go", where: 'chat' },
  { name: 'trivia', usage: '/trivia', description: 'A trivia question everyone can answer, with the answer hidden', where: 'chat' },
  { name: 'roll', usage: '/roll 20  (sides, 2 to 50)  or  /roll 2d6', description: 'Roll dice for everyone to see', where: 'chat' },
  { name: 'flip', usage: '/flip', description: 'Flip a coin for everyone to see', where: 'chat' },
  { name: '8ball', usage: '/8ball will it snow tomorrow?', description: 'Ask the magic 8-ball a yes-or-no question', where: 'chat' },
  { name: 'choose', usage: '/choose pizza | tacos | sushi', description: 'Let Pulse pick for you', where: 'chat' },
  { name: 'rps', usage: '/rps rock', description: 'Rock, paper, scissors against Pulse', where: 'chat' },
  { name: 'rate', usage: '/rate pineapple pizza', description: 'Rate anything out of 10', where: 'chat' },
  { name: 'ship', usage: '/ship @sam @alex', description: 'How compatible are two people (or things)?', where: 'chat' },
  { name: 'joke', usage: '/joke', description: 'Tell a joke (the punchline is hidden)', where: 'chat' },
  { name: 'weather', usage: '/weather Chicago', description: 'Post the weather for a place', where: 'chat' },
  { name: 'hug', usage: '/hug @username', description: 'Send someone a hug', where: 'chat' },
  { name: 'highfive', usage: '/highfive @username', description: 'High-five someone', where: 'chat' },
  { name: 'wave', usage: '/wave @username', description: 'Wave at someone', where: 'chat' },
  { name: 'me', usage: '/me does a little dance', description: 'Say what you are doing, in italics', where: 'chat' },
  { name: 'spoiler', usage: '/spoiler the ending', description: 'Hide text until someone clicks it', where: 'chat' },
  { name: 'mock', usage: '/mock i am very serious', description: 'tHiS kInD oF tExT', where: 'chat' },
  { name: 'clap', usage: '/clap this is the way', description: 'Put claps between your words', where: 'chat' },
  { name: 'shrug', usage: '/shrug (text)', description: 'Add a shrug to your message', where: 'chat' },
  { name: 'tableflip', usage: '/tableflip (text)', description: 'Flip a table', where: 'chat' },
  { name: 'unflip', usage: '/unflip (text)', description: 'Put the table back', where: 'chat' },
  { name: 'lenny', usage: '/lenny (text)', description: 'Add a lenny face', where: 'chat' },
  { name: 'kick', usage: '/kick @username', description: 'Remove someone from this server. They can rejoin with an invite.', where: 'server' },
  { name: 'ban', usage: '/ban @username', description: "Remove someone and stop them rejoining, even with an invite", where: 'server' },
  { name: 'unban', usage: '/unban @username', description: 'Let a banned person rejoin', where: 'server' },
  { name: 'pulse', usage: '/pulse what you want done', description: 'Ask PULSE to do something for you', where: 'anywhere' },
  { name: 'carl', usage: '/carl your question', description: 'Ask CARL BOT for help with Pulse', where: 'anywhere' },
  { name: 'overview', usage: '/overview anything', description: 'Ask Overview anything (it can search the web)', where: 'anywhere' },
];

/** "/kick @sam rude" → { name: 'kick', rest: '@sam rude' }. Null if it isn't a command. */
export function parseCommand(text: string): { name: string; rest: string } | null {
  const m = /^\/([a-z0-9]+)(?:\s+([\s\S]*))?$/i.exec(text.trim());
  return m ? { name: m[1].toLowerCase(), rest: (m[2] ?? '').trim() } : null;
}

/** Can this command be used here? */
export function commandFits(c: CommandInfo, place: { server: boolean; botChat: boolean }): boolean {
  if (c.where === 'server') return place.server;
  if (c.where === 'chat') return !place.botChat;
  return true;
}

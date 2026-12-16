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
  { name: 'poll', usage: '/poll Question? | option | option', description: 'Start a poll everyone can vote in', where: 'chat' },
  { name: 'event', usage: '/event Name | when | where', description: 'Plan something: people answer Going, Maybe or Can\'t go', where: 'chat' },
  { name: 'roll', usage: '/roll  (or /roll 20, /roll 2d6)', description: 'Roll dice for everyone to see', where: 'chat' },
  { name: 'flip', usage: '/flip', description: 'Flip a coin for everyone to see', where: 'chat' },
  { name: 'kick', usage: '/kick @username', description: 'Remove someone from this server. They can rejoin with an invite.', where: 'server' },
  { name: 'ban', usage: '/ban @username', description: "Remove someone and stop them rejoining, even with an invite", where: 'server' },
  { name: 'unban', usage: '/unban @username', description: 'Let a banned person rejoin', where: 'server' },
  { name: 'pulse', usage: '/pulse what you want done', description: 'Ask PULSE to do something for you', where: 'anywhere' },
  { name: 'carl', usage: '/carl your question', description: 'Ask CARL BOT for help with Pulse', where: 'anywhere' },
  { name: 'overview', usage: '/overview anything', description: 'Ask Overview anything (it can search the web)', where: 'anywhere' },
];

/** "/kick @sam rude" → { name: 'kick', rest: '@sam rude' }. Null if it isn't a command. */
export function parseCommand(text: string): { name: string; rest: string } | null {
  const m = /^\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(text.trim());
  return m ? { name: m[1].toLowerCase(), rest: (m[2] ?? '').trim() } : null;
}

/** Can this command be used here? */
export function commandFits(c: CommandInfo, place: { server: boolean; botChat: boolean }): boolean {
  if (c.where === 'server') return place.server;
  if (c.where === 'chat') return !place.botChat;
  return true;
}

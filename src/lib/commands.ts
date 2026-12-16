/** Slash commands. Typed in the message box; never sent as messages. */
export interface CommandInfo {
  name: string;
  usage: string;
  description: string;
  /** "server": only in a server's text channel. */
  where: 'anywhere' | 'server';
}

export const COMMANDS: CommandInfo[] = [
  { name: 'help', usage: '/help', description: 'Show every command', where: 'anywhere' },
  { name: 'kick', usage: '/kick @username', description: 'Remove someone from this server. They can rejoin with an invite.', where: 'server' },
  { name: 'ban', usage: '/ban @username', description: "Remove someone and stop them rejoining, even with an invite", where: 'server' },
  { name: 'unban', usage: '/unban @username', description: 'Let a banned person rejoin', where: 'server' },
  { name: 'pulse', usage: '/pulse what you want done', description: 'Ask PULSE to do something for you', where: 'anywhere' },
  { name: 'carl', usage: '/carl your question', description: 'Ask CARL BOT for help', where: 'anywhere' },
];

/** "/kick @sam rude" → { name: 'kick', rest: '@sam rude' }. Null if it isn't a command. */
export function parseCommand(text: string): { name: string; rest: string } | null {
  const m = /^\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(text.trim());
  return m ? { name: m[1].toLowerCase(), rest: (m[2] ?? '').trim() } : null;
}

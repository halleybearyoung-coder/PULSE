import { backend } from '../api/backend';
import { CARL_CHANNEL_ID } from '../lib/carl';
import { OVERVIEW_CHANNEL_ID } from '../lib/overviewBot';
import { COMMANDS, parseCommand } from '../lib/commands';
import { formatEvent, formatPoll } from '../lib/polls';
import { isBotChannel, PULSE_CHANNEL_ID, PULSE_USER_ID } from '../lib/pulseBot';
import type { ID, Server, User } from '../types';
import { goHome, sendMessage } from './actions';
import { get, localMessage } from './store';

/** Reply from PULSE that only you see. */
const note = (channelId: ID, text: string) => localMessage(channelId, PULSE_USER_ID, text);

/** Run a slash command typed in `channelId`. Returns false if the text isn't a command we know. */
export async function runCommand(channelId: ID, text: string): Promise<boolean> {
  const cmd = parseCommand(text);
  if (!cmd) return false;
  const info = COMMANDS.find((c) => c.name === cmd.name);
  if (!info) {
    note(channelId, `I don't know **/${cmd.name}**. Type **/help** to see every command.`);
    return true;
  }
  const s = get();
  const ch = s.channels[channelId];
  const server = ch?.serverId ? s.servers[ch.serverId] : undefined;

  switch (info.name) {
    case 'help': {
      const lines = COMMANDS.map((c) => `**${c.usage}**: ${c.description}${c.where === 'server' ? ' *(server owners, in a server)*' : ''}`);
      note(
        channelId,
        ['**Commands**', ...lines, '', '**Bots** (in your direct messages):', '**PULSE** does things for you, like making a server and inviting friends. It asks before every step.', '**CARL BOT** answers questions about Pulse.', '**Overview** answers questions about anything, searches the web, and can do things for you when you ask.'].join(
          '\n',
        ),
      );
      return true;
    }
    case 'poll':
    case 'event':
    case 'roll':
    case 'flip': {
      if (isBotChannel(channelId)) {
        note(channelId, `**/${info.name}** works in servers and direct messages with people.`);
        return true;
      }
      let content: string;
      try {
        content = fun(info.name, cmd.rest);
      } catch (err) {
        note(channelId, `${(err as Error).message}\nTry: **${info.usage}**`);
        return true;
      }
      void sendMessage(channelId, content);
      return true;
    }
    case 'pulse':
    case 'carl':
    case 'overview': {
      const target = info.name === 'pulse' ? PULSE_CHANNEL_ID : info.name === 'overview' ? OVERVIEW_CHANNEL_ID : CARL_CHANNEL_ID;
      goHome(target);
      if (cmd.rest) void sendMessage(target, cmd.rest);
      return true;
    }
    case 'kick':
    case 'ban':
    case 'unban': {
      if (!server) {
        note(channelId, `**/${info.name}** only works in a server's text channel.`);
        return true;
      }
      if (server.ownerId !== s.me?.id) {
        note(channelId, `Only the owner of **${server.name}** can use **/${info.name}**.`);
        return true;
      }
      const target = findPerson(server, cmd.rest, info.name === 'unban');
      if (typeof target === 'string') {
        note(channelId, target);
        return true;
      }
      if (target.id === s.me?.id) {
        note(channelId, `You can't ${info.name} yourself.`);
        return true;
      }
      try {
        if (info.name === 'kick') await backend.kickMember(server.id, target.id, { announceIn: channelId });
        else if (!backend.banMember || !backend.unbanMember) throw new Error("Bans aren't supported on this server backend.");
        else if (info.name === 'ban') await backend.banMember(server.id, target.id, { announceIn: channelId });
        else {
          await backend.unbanMember(server.id, target.id);
          note(channelId, `Unbanned **${target.displayName}** (@${target.username}). They can join again with an invite.`);
        }
      } catch (err) {
        note(channelId, `Couldn't ${info.name} **@${target.username}**: ${(err as Error).message}`);
      }
      return true;
    }
  }
  return false;
}

/** A random whole number from 1 to n. */
function rand(n: number): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return (a[0] % n) + 1;
}

/** The message a /poll, /event, /roll or /flip posts. Throws if what they typed doesn't work. */
function fun(name: string, rest: string): string {
  const parts = rest
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean);
  switch (name) {
    case 'poll':
      if (parts.length < 3) throw new Error('Give a question and at least 2 options, split with |.');
      return formatPoll(parts[0], parts.slice(1));
    case 'event':
      if (parts.length < 2) throw new Error('Give the event a name and a time, split with |.');
      return formatEvent({ title: parts[0], when: parts[1], where: parts[2], details: parts.slice(3).join('\n') });
    case 'flip':
      return `🪙 flipped a coin: **${rand(2) === 1 ? 'Heads' : 'Tails'}**`;
    default: {
      const m = /^(?:(\d{1,2})?d)?(\d{1,4})?$/i.exec(rest.replace(/\s+/g, '')) ?? [];
      const count = Math.min(Number(m[1] || 1), 10);
      const sides = Number(m[2] || 6);
      if (!m.length || sides < 2) throw new Error('Say how many sides, like **/roll 20**, or dice, like **/roll 2d6**.');
      const rolls = Array.from({ length: count }, () => rand(sides));
      const total = rolls.reduce((a, b) => a + b, 0);
      return count > 1 ? `🎲 rolled **${total}** (${count}d${sides}: ${rolls.join(' + ')})` : `🎲 rolled **${total}** (1 to ${sides})`;
    }
  }
}

/** "@sam", "sam" or "Sam Smith" → a member (or, for /unban, a banned person). A string is an error to show. */
function findPerson(server: Server, raw: string, banned: boolean): User | string {
  const who = raw.trim().split(/\s+/)[0]?.replace(/^@/, '').toLowerCase();
  if (!who) return `Say who: for example **/${banned ? 'unban' : 'kick'} @username**.`;
  const { users } = get();
  const ids = banned ? (server.bannedIds ?? []) : server.memberIds;
  const people = ids.map((id) => users[id]).filter((u): u is User => !!u);
  const match = people.find((u) => u.username === who) ?? people.filter((u) => u.displayName.toLowerCase() === who)[0];
  if (match) return match;
  return banned ? `**@${who}** isn't banned from **${server.name}**.` : `There's no **@${who}** in **${server.name}**.`;
}

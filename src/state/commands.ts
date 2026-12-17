import { backend } from '../api/backend';
import { CARL_CHANNEL_ID } from '../lib/carl';
import { OVERVIEW_CHANNEL_ID } from '../lib/overviewBot';
import { COMMANDS, parseCommand } from '../lib/commands';
import { formatEvent, formatPoll } from '../lib/polls';
import { weather } from '../lib/freeSearch';
import { gifSearchEnabled } from '../lib/gifs';
import {
  action,
  choose,
  clap,
  eightBall,
  flipText,
  joke,
  LENNY,
  me,
  mock,
  parseDice,
  rate,
  rockPaperScissors,
  rollText,
  SHRUG,
  ship,
  spoiler,
  TABLEFLIP,
  trivia,
  UNFLIP,
  withFace,
} from '../lib/fun';
import { isBotChannel, PULSE_CHANNEL_ID, PULSE_USER_ID } from '../lib/pulseBot';
import type { ID, Server, User } from '../types';
import { goHome, sendMessage } from './actions';
import { get, localMessage, set } from './store';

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
    case 'gif': {
      if (isBotChannel(channelId)) {
        note(channelId, '**/gif** works in servers and direct messages with people.');
        return true;
      }
      if (!gifSearchEnabled()) {
        note(channelId, "GIF search isn't set up on this Pulse yet. You can still upload GIF files or paste links to GIFs.");
        return true;
      }
      set({ gifSearch: { channelId, q: cmd.rest } });
      return true;
    }
    case 'poll':
    case 'event':
    case 'roll':
    case 'flip':
    case 'trivia':
    case '8ball':
    case 'choose':
    case 'rps':
    case 'rate':
    case 'ship':
    case 'joke':
    case 'weather':
    case 'hug':
    case 'highfive':
    case 'wave':
    case 'me':
    case 'spoiler':
    case 'mock':
    case 'clap':
    case 'shrug':
    case 'tableflip':
    case 'unflip':
    case 'lenny': {
      if (isBotChannel(channelId)) {
        note(channelId, `**/${info.name}** works in servers and direct messages with people.`);
        return true;
      }
      let content: string;
      try {
        content = await fun(info.name, cmd.rest);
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

/** The message a fun command posts. Throws if what they typed doesn't work. */
async function fun(name: string, rest: string): Promise<string> {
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
    case 'roll': {
      const { count, sides } = parseDice(rest);
      return rollText(count, sides);
    }
    case 'flip':
      return flipText();
    case '8ball':
      return eightBall(rest);
    case 'choose':
      return choose(rest);
    case 'rps':
      return rockPaperScissors(rest);
    case 'rate':
      return rate(rest);
    case 'ship':
      return ship(rest);
    case 'joke':
      return joke();
    case 'trivia':
      return trivia();
    case 'weather': {
      if (!rest.trim()) throw new Error('Where? Like **/weather Chicago**.');
      const units = /^en-US|^en-LR|^my/.test(navigator.language) ? 'fahrenheit' : 'celsius';
      const w = await weather(rest, 1, units);
      // "Weather for X:\nNow: …\n2026-12-16: …" → one friendly post
      const [head, now, today] = w.text.split('\n');
      return `🌤️ **${head.replace(/^Weather for |:$/g, '')}**\n${now ?? ''}\n${today ? `Today: ${today.replace(/^\d{4}-\d{2}-\d{2}: /, '')}` : ''}`.trim();
    }
    case 'hug':
    case 'highfive':
    case 'wave':
      return action(name, rest);
    case 'me':
      return me(rest);
    case 'spoiler':
      return spoiler(rest);
    case 'mock':
      return mock(rest);
    case 'clap':
      return clap(rest);
    case 'shrug':
      return withFace(rest, SHRUG);
    case 'tableflip':
      return withFace(rest, TABLEFLIP);
    case 'unflip':
      return withFace(rest, UNFLIP);
    case 'lenny':
      return withFace(rest, LENNY);
  }
  throw new Error('Unknown command.');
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

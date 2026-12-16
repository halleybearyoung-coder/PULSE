import { backend } from '../api/backend';
import { CARL_CHANNEL_ID } from '../lib/carl';
import { COMMANDS, parseCommand } from '../lib/commands';
import { PULSE_CHANNEL_ID, PULSE_USER_ID } from '../lib/pulseBot';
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
        ['**Commands**', ...lines, '', '**Bots** (in your direct messages):', '**PULSE** does things for you, like making a server and inviting friends. It asks before every step.', '**CARL BOT** answers questions about Pulse.'].join(
          '\n',
        ),
      );
      return true;
    }
    case 'pulse':
    case 'carl': {
      const target = info.name === 'pulse' ? PULSE_CHANNEL_ID : CARL_CHANNEL_ID;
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

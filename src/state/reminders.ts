/**
 * Reminders PULSE sets for you ("remind me in 20 minutes to…"). They're kept in this browser
 * and go off while Pulse is open; one that came due while Pulse was closed goes off the next
 * time you open it.
 */
import { getNotifyPrefs, showNotification } from '../lib/notifications';
import { PULSE_CHANNEL_ID, PULSE_USER_ID, pulseUser } from '../lib/pulseBot';
import { ping } from '../lib/sounds';
import { selectChannel } from './actions';
import { get, localMessage } from './store';

export interface Reminder {
  id: string;
  at: number;
  text: string;
}

const key = () => `pulse.reminders.${get().me?.id ?? 'none'}`;

export function listReminders(): Reminder[] {
  try {
    const list = JSON.parse(localStorage.getItem(key()) ?? '[]') as Reminder[];
    return Array.isArray(list) ? list.sort((a, b) => a.at - b.at) : [];
  } catch {
    return [];
  }
}

function save(list: Reminder[]) {
  try {
    localStorage.setItem(key(), JSON.stringify(list));
  } catch {
    /* private mode: reminders only last until the page closes */
  }
}

export function addReminder(text: string, at: number): Reminder {
  const list = listReminders();
  if (list.length >= 50) throw new Error('You have 50 reminders already. Cancel some first.');
  const r = { id: crypto.randomUUID().slice(0, 8), at, text };
  save([...list, r]);
  return r;
}

export function cancelReminder(id: string): Reminder | null {
  const list = listReminders();
  const r = list.find((x) => x.id === id) ?? null;
  if (r) save(list.filter((x) => x !== r));
  return r;
}

function check() {
  if (!get().me) return;
  const now = Date.now();
  const list = listReminders();
  const due = list.filter((r) => r.at <= now);
  if (!due.length) return;
  save(list.filter((r) => r.at > now));
  for (const r of due) {
    const late = now - r.at > 2 * 60_000;
    localMessage(PULSE_CHANNEL_ID, PULSE_USER_ID, `⏰ **Reminder:** ${r.text}${late ? `\n*(This was due ${new Date(r.at).toLocaleString()}, while Pulse was closed.)*` : ''}`);
    const p = getNotifyPrefs();
    if (p.enabled && p.pulse) {
      if (p.sound) ping();
      showNotification({ title: '⏰ Reminder from PULSE', body: r.text, icon: pulseUser.avatarUrl, tag: `reminder-${r.id}`, channelId: PULSE_CHANNEL_ID, onClick: () => selectChannel(PULSE_CHANNEL_ID) });
    }
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

export function startReminders() {
  if (timer) return;
  timer = setInterval(check, 10_000);
  setTimeout(check, 3000);
}

import { BellOff, BellRing, CheckCircle2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { askNotifyPermission, getNotifyPrefs, notifyPermission, setNotifyPrefs, showNotification, type NotifyPrefs } from '../../lib/notifications';
import { ping } from '../../lib/sounds';
import { toast } from '../../state/store';

const CHOICES: { key: keyof NotifyPrefs; label: string; hint: string }[] = [
  { key: 'dms', label: 'Direct messages', hint: 'Including replies from CARL BOT and PULSE.' },
  { key: 'mentions', label: '@mentions in servers', hint: 'When someone writes @your-username, @everyone or @here.' },
  { key: 'allServer', label: 'Every server message', hint: 'Can get busy in active servers.' },
  { key: 'friendRequests', label: 'Friend requests', hint: 'New requests, and when someone accepts yours.' },
  { key: 'calls', label: 'Incoming calls', hint: 'Stays on screen until you click it.' },
  { key: 'pulse', label: 'PULSE approvals', hint: 'When PULSE is waiting for you to approve a step.' },
  { key: 'sound', label: 'Notification sound', hint: 'A short ping. Works even without browser notifications.' },
];

export function NotificationsTab() {
  const [prefs, setPrefs] = useState(getNotifyPrefs);
  const [perm, setPerm] = useState(notifyPermission);

  // The permission can change in the browser's own site settings.
  useEffect(() => {
    const recheck = () => setPerm(notifyPermission());
    window.addEventListener('focus', recheck);
    let status: PermissionStatus | null = null;
    navigator.permissions
      ?.query({ name: 'notifications' })
      .then((s) => {
        status = s;
        s.onchange = recheck;
      })
      .catch(() => {});
    return () => {
      window.removeEventListener('focus', recheck);
      if (status) status.onchange = null;
    };
  }, []);

  const update = (p: Partial<NotifyPrefs>) => {
    setNotifyPrefs(p);
    setPrefs(getNotifyPrefs());
  };

  const allow = async () => {
    const result = await askNotifyPermission();
    setPerm(result);
    if (result === 'denied') toast('Your browser blocked notifications. See the steps below to allow them.', 'error');
  };

  const test = () => {
    if (prefs.sound) ping();
    if (!showNotification({ title: 'Test notification', body: 'This is how Pulse notifications look.' })) toast("Your browser didn't show it. Check its notification settings.", 'error');
  };

  return (
    <>
      <h2>Notifications</h2>
      <div className={`notify-status ${perm}`}>
        {perm === 'granted' && (
          <>
            <CheckCircle2 size={20} />
            <span>Your browser lets Pulse show notifications.</span>
            <button className="btn small" onClick={test}>
              Send a test
            </button>
          </>
        )}
        {perm === 'default' && (
          <>
            <BellRing size={20} />
            <span>Pulse needs your browser's permission to show notifications.</span>
            <button className="btn primary small" onClick={() => void allow()}>
              Allow notifications
            </button>
          </>
        )}
        {perm === 'denied' && (
          <>
            <BellOff size={20} />
            <span>
              Your browser is blocking notifications from this site. To allow them, click the icon to the left of the web address, set <b>Notifications</b> to <b>Allow</b>, then reload
              the page.
            </span>
          </>
        )}
        {perm === 'unsupported' && (
          <>
            <BellOff size={20} />
            <span>
              This browser can't show notifications. On an iPhone or iPad, open Pulse in Safari, tap <b>Share → Add to Home Screen</b>, and use it from there.
            </span>
          </>
        )}
      </div>

      <label className="toggle-row">
        <span>
          <b>Notifications on this device</b>
          <small>Turn everything below on or off. Do Not Disturb status also silences them.</small>
        </span>
        <input type="checkbox" className="switch" checked={prefs.enabled} onChange={(e) => update({ enabled: e.target.checked })} />
      </label>
      <div className="divider" />
      <fieldset className="notify-choices" disabled={!prefs.enabled}>
        <h3>Notify me about</h3>
        {CHOICES.map((c) => (
          <label key={c.key} className="toggle-row">
            <span>
              <b>{c.label}</b>
              <small>{c.hint}</small>
            </span>
            <input type="checkbox" className="switch" checked={prefs[c.key]} onChange={(e) => update({ [c.key]: e.target.checked })} />
          </label>
        ))}
      </fieldset>
      <p className="muted small">
        Notifications appear while Pulse is open in a browser tab, even one in the background, and never for the chat you're looking at. They're saved for this device only.
      </p>
    </>
  );
}

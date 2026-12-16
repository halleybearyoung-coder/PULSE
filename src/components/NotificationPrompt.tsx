import { Bell, X } from 'lucide-react';
import { useState } from 'react';
import { askNotifyPermission, dismissPrompt, getNotifyPrefs, notifyPermission, promptDismissed, showNotification } from '../lib/notifications';
import { toast } from '../state/store';

/** Asks once (from a click, as browsers require) whether Pulse may show desktop notifications. */
export function NotificationPrompt() {
  const [hidden, setHidden] = useState(() => promptDismissed() || notifyPermission() !== 'default' || !getNotifyPrefs().enabled);
  if (hidden) return null;

  const close = () => {
    dismissPrompt();
    setHidden(true);
  };
  const enable = async () => {
    const result = await askNotifyPermission();
    close();
    if (result === 'granted') {
      toast('Notifications are on. Change them in Settings → Notifications.', 'success');
      showNotification({ title: 'Notifications are on', body: "You'll get a notification when someone messages you." });
    } else if (result === 'denied') {
      toast('Your browser blocked notifications. You can allow them later from the icon next to the web address.', 'error');
    }
  };

  return (
    <div className="notify-prompt" role="region" aria-label="Turn on notifications">
      <button className="icon-btn notify-close" aria-label="Not now" onClick={close}>
        <X size={14} />
      </button>
      <div className="notify-title">
        <Bell size={16} /> Get notified
      </div>
      <p>Know when friends message you, mention you or call, even in another tab.</p>
      <button className="btn primary small" onClick={() => void enable()}>
        Enable notifications
      </button>
    </div>
  );
}

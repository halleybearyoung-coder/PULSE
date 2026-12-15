import { Phone, PhoneOff, Video } from 'lucide-react';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { backend } from '../api/backend';
import { callManager } from '../calls/CallManager';
import { ringer } from '../lib/sounds';
import { goHome } from '../state/actions';
import { set, useStore } from '../state/store';
import { Avatar } from './ui';

export function IncomingCall() {
  const incoming = useStore((s) => s.incomingCall);
  const caller = useStore((s) => (incoming ? s.users[incoming.callerId] : undefined));
  const me = useStore((s) => s.me);

  useEffect(() => {
    if (!incoming) return;
    if (me?.status !== 'dnd') ringer.start('incoming');
    const timeout = setTimeout(() => set({ incomingCall: null }), 45_000);
    return () => {
      clearTimeout(timeout);
      ringer.stop();
    };
  }, [incoming, me?.status]);

  if (!incoming || !caller || !me) return null;

  const accept = async (video: boolean) => {
    set({ incomingCall: null });
    goHome(incoming.channelId);
    await callManager.join(incoming.channelId, { video });
  };
  const decline = () => {
    set({ incomingCall: null });
    backend.sendSignal({ type: 'decline', from: me.id, to: incoming.callerId, channelId: incoming.channelId });
  };

  return createPortal(
    <div className="incoming-call" role="alertdialog" aria-label={`Incoming call from ${caller.displayName}`}>
      <div className="ring-pulse">
        <Avatar user={caller} size={80} />
      </div>
      <h3>{caller.displayName}</h3>
      <p>Incoming call…</p>
      <div className="row gap">
        <button className="icon-btn round decline" onClick={decline} data-tip="Decline" aria-label="Decline">
          <PhoneOff size={22} />
        </button>
        <button className="icon-btn round accept" onClick={() => void accept(true)} data-tip="Join with video" aria-label="Accept with video">
          <Video size={22} />
        </button>
        <button className="icon-btn round accept" onClick={() => void accept(false)} data-tip="Join call" aria-label="Accept">
          <Phone size={22} />
        </button>
      </div>
    </div>,
    document.body,
  );
}

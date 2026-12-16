import { HeadphoneOff, Headphones, Maximize2, Mic, MicOff, Minimize2, MonitorUp, Phone, PhoneOff, Video, VideoOff, Volume2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { callManager, useCall } from '../calls/CallManager';
import { cls, formatDuration } from '../lib/format';
import { showProfile } from '../state/actions';
import { dmPartner, useStore } from '../state/store';
import type { ID, User, VoiceState } from '../types';
import { Avatar, IconButton, MobileBack, Spinner } from './ui';

function VideoEl({ stream, mirror, version }: { stream: MediaStream; mirror?: boolean; version: number }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const tracks = stream.getVideoTracks();
    const current = el.srcObject as MediaStream | null;
    if (!current || current.getVideoTracks()[0] !== tracks[0]) el.srcObject = new MediaStream(tracks);
    el.play().catch(() => {});
  }, [stream, version]);
  return <video ref={ref} autoPlay playsInline muted className={cls(mirror && 'mirror')} />;
}

function hasLiveVideo(stream: MediaStream | null | undefined) {
  return !!stream?.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted);
}

function Tile({
  user,
  state,
  stream,
  isMe,
  speaking,
  connection,
  focused,
  onFocus,
  version,
}: {
  user: User;
  state: VoiceState | undefined;
  stream: MediaStream | null;
  isMe: boolean;
  speaking: boolean;
  connection?: RTCPeerConnectionState;
  focused: boolean;
  onFocus: () => void;
  version: number;
}) {
  const wantsVideo = !!state && (state.video || state.screen);
  const showVideo = wantsVideo && (isMe ? !!stream : hasLiveVideo(stream));
  const connecting = !isMe && connection && connection !== 'connected';
  return (
    <div className={cls('tile', speaking && 'speaking', focused && 'focused', showVideo && 'has-video')} onClick={onFocus}>
      {showVideo && stream ? (
        <VideoEl stream={stream} mirror={isMe && state?.video} version={version} />
      ) : (
        <div className="tile-avatar" style={{ background: user.accentColor }}>
          <Avatar user={user} size={focused ? 112 : 80} speaking={speaking} />
        </div>
      )}
      <div className="tile-label">
        {state?.deafened ? <HeadphoneOff size={14} /> : state?.muted && <MicOff size={14} />}
        <span className="truncate">{user.displayName}</span>
        {state?.screen && <span className="live-pill">LIVE</span>}
      </div>
      {connecting && (
        <div className="tile-connecting">
          {connection === 'failed' ? 'Connection failed' : <><Spinner size={14} /> Connecting…</>}
        </div>
      )}
      <button className="tile-focus icon-btn" aria-label={focused ? 'Exit focus' : 'Focus'} onClick={(e) => (e.stopPropagation(), onFocus())}>
        {focused ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
      </button>
    </div>
  );
}

export function CallControls() {
  const call = useCall();
  return (
    <div className="call-controls">
      <IconButton label={call.video ? 'Turn Off Camera' : 'Turn On Camera'} onClick={() => callManager.toggleCamera()} className={cls('round', call.video && 'on')}>
        {call.video ? <Video size={22} /> : <VideoOff size={22} />}
      </IconButton>
      <IconButton label={call.screen ? 'Stop Sharing' : 'Share Your Screen'} onClick={() => callManager.toggleScreen()} className={cls('round', call.screen && 'on')}>
        <MonitorUp size={22} />
      </IconButton>
      <IconButton label={call.muted ? 'Unmute' : 'Mute'} onClick={() => callManager.toggleMute()} className={cls('round', call.muted && 'off')}>
        {call.muted ? <MicOff size={22} /> : <Mic size={22} />}
      </IconButton>
      <IconButton label={call.deafened ? 'Undeafen' : 'Deafen'} onClick={() => callManager.toggleDeafen()} className={cls('round', call.deafened && 'off')}>
        {call.deafened ? <HeadphoneOff size={22} /> : <Headphones size={22} />}
      </IconButton>
      <IconButton label="Disconnect" onClick={() => callManager.leave()} className="round hangup">
        <PhoneOff size={22} />
      </IconButton>
    </div>
  );
}

function useElapsed(since: number | undefined) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  return since ? formatDuration(now - since) : '';
}

/** The grid of participants for a voice channel or a DM call. */
export function CallStage({ channelId, variant }: { channelId: ID; variant: 'room' | 'dm' }) {
  const call = useCall();
  const voice = useStore((s) => s.voice);
  const users = useStore((s) => s.users);
  const me = useStore((s) => s.me)!;
  const channel = useStore((s) => s.channels[channelId]);
  const [focus, setFocus] = useState<ID | null>(null);

  const states = useMemo(
    () =>
      Object.values(voice)
        .filter((v) => v.channelId === channelId)
        .sort((a, b) => a.joinedAt - b.joinedAt),
    [voice, channelId],
  );
  const inCall = call.channelId === channelId;
  const myState = voice[me.id];
  const elapsed = useElapsed(inCall ? (states[0]?.joinedAt ?? myState?.joinedAt) : undefined);

  // Auto-focus whoever starts screen sharing.
  const sharer = states.find((s) => s.screen && s.userId !== me.id)?.userId;
  useEffect(() => {
    if (sharer) setFocus(sharer);
  }, [sharer]);

  if (!channel) return null;
  const partner = channel.serverId === null ? users[dmPartner(channel, me.id) ?? ''] : undefined;

  if (!inCall) {
    const others = states.map((s) => users[s.userId]).filter(Boolean);
    return (
      <div className={cls('call-stage', variant, 'idle')}>
        <div className="call-idle">
          {others.length > 0 ? (
            <>
              <div className="call-idle-avatars">
                {others.slice(0, 6).map((u) => (
                  <Avatar key={u.id} user={u} size={64} />
                ))}
              </div>
              <h3>{variant === 'dm' ? 'Call in progress' : `${others.length} ${others.length === 1 ? 'person is' : 'people are'} here`}</h3>
            </>
          ) : (
            <>
              <div className="call-idle-icon">
                <Volume2 size={40} />
              </div>
              <h3>{channel.name}</h3>
              <p>No one's here yet. Jump in and others will see you in the channel list.</p>
            </>
          )}
          <div className="row gap">
            <button className="btn success" onClick={() => callManager.join(channelId)}>
              <Phone size={16} /> {variant === 'dm' ? 'Join Call' : 'Join Voice'}
            </button>
            <button className="btn ghost" onClick={() => callManager.join(channelId, { video: true })}>
              <Video size={16} /> Join with Video
            </button>
          </div>
        </div>
      </div>
    );
  }

  const ringing = variant === 'dm' && states.filter((s) => s.userId !== me.id).length === 0;
  const tiles = states.length ? states : myState ? [myState] : [];

  return (
    <div className={cls('call-stage', variant, focus && 'has-focus')}>
      <div className="call-top">
        <span className="call-title">
          {variant === 'room' ? (
            <>
              <Volume2 size={16} /> {channel.name}
            </>
          ) : ringing ? (
            'Ringing…'
          ) : (
            'In call'
          )}
        </span>
        <span className="call-timer">{!ringing && elapsed}</span>
      </div>
      {ringing && partner ? (
        <div className="ringing">
          <div className="ring-pulse">
            <Avatar user={partner} size={96} />
          </div>
          <p>
            Calling <b>{partner.displayName}</b>…
          </p>
        </div>
      ) : (
        <div className={cls('tiles', `n${Math.min(tiles.length, 9)}`)}>
          {tiles.map((s) => {
            const u = users[s.userId];
            if (!u) return null;
            const isMe = s.userId === me.id;
            if (focus && focus !== s.userId && tiles.length > 1) return null;
            return (
              <Tile
                key={s.userId}
                user={u}
                state={s}
                stream={isMe ? call.localVideo : (call.streams[s.userId] ?? null)}
                isMe={isMe}
                speaking={!!call.speaking[s.userId]}
                connection={call.connection[s.userId]}
                focused={focus === s.userId}
                onFocus={() => setFocus(focus === s.userId ? null : s.userId)}
                version={call.version}
              />
            );
          })}
        </div>
      )}
      {focus && tiles.length > 1 && (
        <div className="tile-strip">
          {tiles
            .filter((s) => s.userId !== focus)
            .map((s) => {
              const u = users[s.userId];
              return u ? (
                <button key={s.userId} className={cls('strip-item', call.speaking[s.userId] && 'speaking')} onClick={() => setFocus(s.userId)} onContextMenu={(e) => (e.preventDefault(), showProfile(u.id, { x: e.clientX, y: e.clientY }))}>
                  <Avatar user={u} size={36} speaking={!!call.speaking[s.userId]} />
                </button>
              ) : null;
            })}
        </div>
      )}
      <CallControls />
    </div>
  );
}

export function VoiceRoom({ channelId }: { channelId: ID }) {
  return (
    <div className="voice-room">
      <MobileBack floating />
      <CallStage channelId={channelId} variant="room" />
    </div>
  );
}

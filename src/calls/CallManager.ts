/**
 * Voice & video calls over WebRTC (full mesh: every participant connects to every other one).
 * Signalling (offer / answer / ICE) goes through backend.sendSignal → your server → the other
 * user's gateway as CALL_SIGNAL. Mesh is fine for small rooms (~6–8 people); for bigger rooms
 * swap this for an SFU such as LiveKit or mediasoup behind the same UI.
 *
 * Each peer connection gets exactly one audio and one video transceiver up front, so toggling
 * camera / screen share is just `sender.replaceTrack()` — no renegotiation needed.
 */
import { useSyncExternalStore } from 'react';
import { backend } from '../api/backend';
import { config } from '../config';
import { limitsFor } from '../lib/premium';
import { blip, ringer } from '../lib/sounds';
import { get, toast } from '../state/store';
import type { CallSignal, GatewayEvent, ID } from '../types';

interface Peer {
  userId: ID;
  pc: RTCPeerConnection;
  stream: MediaStream;
  audioSender: RTCRtpSender | null;
  videoSender: RTCRtpSender | null;
  pendingIce: RTCIceCandidateInit[];
  audioEl: HTMLAudioElement;
  initiator: boolean;
}

export interface CallSnapshot {
  channelId: ID | null;
  muted: boolean;
  deafened: boolean;
  video: boolean;
  screen: boolean;
  /** Your own camera / screen, for the self-view tile. */
  localVideo: MediaStream | null;
  streams: Record<ID, MediaStream>;
  connection: Record<ID, RTCPeerConnectionState>;
  speaking: Record<ID, boolean>;
  version: number;
}

// ── device preferences ─────────────────────────────────

export interface AvPrefs {
  micId: string;
  camId: string;
  speakerId: string;
  noiseSuppression: boolean;
  echoCancellation: boolean;
}

const AV_KEY = 'pulse.av';

export function getAvPrefs(): AvPrefs {
  const defaults: AvPrefs = { micId: '', camId: '', speakerId: '', noiseSuppression: true, echoCancellation: true };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(AV_KEY) ?? '{}') };
  } catch {
    return defaults;
  }
}

export function setAvPrefs(patch: Partial<AvPrefs>) {
  localStorage.setItem(AV_KEY, JSON.stringify({ ...getAvPrefs(), ...patch }));
}

export function micConstraints(): MediaTrackConstraints {
  const p = getAvPrefs();
  return {
    deviceId: p.micId ? { ideal: p.micId } : undefined,
    noiseSuppression: p.noiseSuppression,
    echoCancellation: p.echoCancellation,
    autoGainControl: true,
  };
}

export function camConstraints(): MediaTrackConstraints {
  const p = getAvPrefs();
  return { deviceId: p.camId ? { ideal: p.camId } : undefined, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
}

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

const EMPTY: CallSnapshot = {
  channelId: null,
  muted: false,
  deafened: false,
  video: false,
  screen: false,
  localVideo: null,
  streams: {},
  connection: {},
  speaking: {},
  version: 0,
};

class CallManager {
  private snap: CallSnapshot = EMPTY;
  private listeners = new Set<() => void>();
  private peers = new Map<ID, Peer>();
  private audioTrack: MediaStreamTrack | null = null;
  private videoTrack: MediaStreamTrack | null = null;
  private audioCtx: AudioContext | null = null;
  private analysers = new Map<ID, { analyser: AnalyserNode; source: MediaStreamAudioSourceNode; data: Uint8Array<ArrayBuffer> }>();
  private lastLoud = new Map<ID, number>();
  private speakTimer: ReturnType<typeof setInterval> | undefined;
  private ringTimeout: ReturnType<typeof setTimeout> | undefined;
  /** The user's own mute/deafen choice; survives between calls. */
  private userMuted = false;
  private userDeafened = false;
  private busy = false;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getSnapshot = () => this.snap;

  private update(patch: Partial<CallSnapshot>) {
    this.snap = { ...this.snap, ...patch, version: this.snap.version + 1 };
    this.listeners.forEach((l) => l());
  }

  private get me(): ID | undefined {
    return get().me?.id;
  }

  private othersInChannel(): ID[] {
    const { voice } = get();
    return Object.values(voice)
      .filter((v) => v.channelId === this.snap.channelId && v.userId !== this.me)
      .map((v) => v.userId);
  }

  // ── joining & leaving ─────────────────────────────────

  async join(channelId: ID, opts: { video?: boolean } = {}) {
    if (this.busy || this.snap.channelId === channelId) return;
    this.busy = true;
    try {
      if (this.snap.channelId) this.leave();
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: micConstraints() });
        this.audioTrack = s.getAudioTracks()[0] ?? null;
      } catch {
        this.audioTrack = null;
        toast("Couldn't use your microphone — you joined muted. Check your browser's mic permission.", 'error');
      }
      this.audioCtx = new AudioContext();
      this.audioCtx.resume().catch(() => {});

      const existing = Object.values(get().voice)
        .filter((v) => v.channelId === channelId && v.userId !== this.me)
        .map((v) => v.userId);

      const muted = this.userMuted || this.userDeafened || !this.audioTrack;
      if (this.audioTrack) this.audioTrack.enabled = !muted;
      this.update({ ...EMPTY, version: this.snap.version, channelId, muted, deafened: this.userDeafened });
      if (this.audioTrack && this.me) this.watchSpeaking(this.me, new MediaStream([this.audioTrack]));
      this.pushVoiceState();
      blip(true);
      for (const uid of existing) this.createPeer(uid, true);
      this.speakTimer = setInterval(() => this.pollSpeaking(), 100);

      const ch = get().channels[channelId];
      if (ch && ch.serverId === null && existing.length === 0) {
        ringer.start('outgoing');
        this.ringTimeout = setTimeout(() => {
          if (this.snap.channelId === channelId && this.othersInChannel().length === 0) {
            toast('No answer');
            this.leave();
          }
        }, 45_000);
      }
      if (opts.video) await this.toggleCamera();
    } finally {
      this.busy = false;
    }
  }

  leave() {
    if (!this.snap.channelId) return;
    try {
      backend.updateVoiceState({ channelId: null, muted: false, deafened: false, video: false, screen: false });
    } catch {
      /* ignore */
    }
    blip(false);
    this.cleanup();
  }

  private cleanup() {
    ringer.stop();
    clearTimeout(this.ringTimeout);
    clearInterval(this.speakTimer);
    for (const id of [...this.peers.keys()]) this.closePeer(id, false);
    this.audioTrack?.stop();
    this.videoTrack?.stop();
    this.audioTrack = null;
    this.videoTrack = null;
    this.analysers.clear();
    this.lastLoud.clear();
    this.audioCtx?.close().catch(() => {});
    this.audioCtx = null;
    this.update({ ...EMPTY, version: this.snap.version, muted: this.userMuted || this.userDeafened, deafened: this.userDeafened });
  }

  private pushVoiceState() {
    const { channelId, muted, deafened, video, screen } = this.snap;
    if (!channelId) return;
    try {
      backend.updateVoiceState({ channelId, muted, deafened, video, screen });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not join voice', 'error');
      this.cleanup();
    }
  }

  // ── controls ──────────────────────────────────────────

  async toggleMute() {
    if (!this.snap.channelId) {
      this.userMuted = !(this.userMuted || this.userDeafened);
      if (!this.userMuted) this.userDeafened = false;
      this.update({ muted: this.userMuted, deafened: this.userDeafened });
      return;
    }
    if (!this.audioTrack) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: micConstraints() });
        this.audioTrack = s.getAudioTracks()[0];
        for (const p of this.peers.values()) await p.audioSender?.replaceTrack(this.audioTrack);
        if (this.me) this.watchSpeaking(this.me, new MediaStream([this.audioTrack]));
      } catch {
        toast('Microphone permission is blocked for this site.', 'error');
        return;
      }
    }
    const muted = !this.snap.muted;
    this.userMuted = muted;
    this.audioTrack.enabled = !muted;
    const patch: Partial<CallSnapshot> = { muted };
    if (!muted && this.snap.deafened) {
      this.userDeafened = false;
      patch.deafened = false;
      this.setRemoteAudioMuted(false);
    }
    this.update(patch);
    this.pushVoiceState();
  }

  toggleDeafen() {
    this.userDeafened = !this.userDeafened;
    const deafened = this.userDeafened;
    if (!this.snap.channelId) {
      this.update({ deafened, muted: this.userMuted || deafened });
      return;
    }
    this.setRemoteAudioMuted(deafened);
    const muted = this.userMuted || deafened || !this.audioTrack;
    if (this.audioTrack) this.audioTrack.enabled = !muted;
    this.update({ deafened, muted });
    this.pushVoiceState();
  }

  private setRemoteAudioMuted(m: boolean) {
    for (const p of this.peers.values()) p.audioEl.muted = m;
  }

  private async setVideoTrack(track: MediaStreamTrack | null) {
    if (this.videoTrack && this.videoTrack !== track) this.videoTrack.stop();
    this.videoTrack = track;
    for (const p of this.peers.values()) await p.videoSender?.replaceTrack(track).catch(() => {});
  }

  async toggleCamera() {
    if (!this.snap.channelId) return;
    if (this.snap.video) {
      await this.setVideoTrack(null);
      this.update({ video: false, localVideo: null });
    } else {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: camConstraints() });
        const track = s.getVideoTracks()[0];
        await this.setVideoTrack(track);
        this.update({ video: true, screen: false, localVideo: new MediaStream([track]) });
      } catch {
        toast("Couldn't start your camera. Check the browser's camera permission.", 'error');
        return;
      }
    }
    this.pushVoiceState();
  }

  async toggleScreen() {
    if (!this.snap.channelId) return;
    if (this.snap.screen) {
      await this.setVideoTrack(null);
      this.update({ screen: false, localVideo: null });
    } else {
      const hd = limitsFor(get().me?.premium ?? 'none').hdStream;
      try {
        const s = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: hd ? 60 : 30 }, height: { ideal: hd ? 1080 : 720 } },
          audio: false,
        });
        const track = s.getVideoTracks()[0];
        track.contentHint = 'detail';
        track.onended = () => {
          if (this.videoTrack === track) {
            void this.setVideoTrack(null);
            this.update({ screen: false, localVideo: null });
            this.pushVoiceState();
          }
        };
        await this.setVideoTrack(track);
        this.update({ screen: true, video: false, localVideo: new MediaStream([track]) });
      } catch {
        return; // user cancelled the picker
      }
    }
    this.pushVoiceState();
  }

  /** Apply a new mic / speaker choice mid-call. */
  async applyDevicePrefs() {
    const prefs = getAvPrefs();
    for (const p of this.peers.values()) (p.audioEl as SinkAudio).setSinkId?.(prefs.speakerId).catch(() => {});
    if (!this.snap.channelId || !this.audioTrack) return;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: micConstraints() });
      const track = s.getAudioTracks()[0];
      track.enabled = !this.snap.muted;
      this.audioTrack.stop();
      this.audioTrack = track;
      for (const p of this.peers.values()) await p.audioSender?.replaceTrack(track);
      if (this.me) this.watchSpeaking(this.me, new MediaStream([track]));
    } catch {
      toast("Couldn't switch microphone", 'error');
    }
  }

  // ── peers ─────────────────────────────────────────────

  private createPeer(userId: ID, initiator: boolean): Peer {
    const channelId = this.snap.channelId!;
    const me = this.me!;
    const pc = new RTCPeerConnection({ iceServers: config.iceServers });
    const audioEl = new Audio() as SinkAudio;
    audioEl.autoplay = true;
    audioEl.muted = this.snap.deafened;
    const speaker = getAvPrefs().speakerId;
    if (speaker) audioEl.setSinkId?.(speaker).catch(() => {});

    const peer: Peer = { userId, pc, stream: new MediaStream(), audioSender: null, videoSender: null, pendingIce: [], audioEl, initiator };
    this.peers.set(userId, peer);

    pc.onicecandidate = (e) => {
      if (e.candidate) backend.sendSignal({ type: 'ice', from: me, to: userId, channelId, candidate: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => {
      if (!peer.stream.getTracks().includes(e.track)) peer.stream.addTrack(e.track);
      if (e.track.kind === 'audio') {
        audioEl.srcObject = new MediaStream([e.track]);
        audioEl.play().catch(() => {});
        this.watchSpeaking(userId, new MediaStream([e.track]));
      }
      const bump = () => this.update({});
      e.track.onunmute = bump;
      e.track.onmute = bump;
      this.update({ streams: { ...this.snap.streams, [userId]: peer.stream } });
    };
    pc.onconnectionstatechange = () => {
      this.update({ connection: { ...this.snap.connection, [userId]: pc.connectionState } });
      if (pc.connectionState === 'connected') {
        clearTimeout(this.ringTimeout);
        ringer.stop();
      }
      // Retry from one side only (lower id) so both ends don't race.
      if (pc.connectionState === 'failed' && me < userId && this.snap.channelId === channelId) {
        this.closePeer(userId, false);
        this.createPeer(userId, true);
      }
    };

    if (initiator) {
      const at = pc.addTransceiver('audio', { direction: 'sendrecv' });
      const vt = pc.addTransceiver('video', { direction: 'sendrecv' });
      peer.audioSender = at.sender;
      peer.videoSender = vt.sender;
      void (async () => {
        try {
          if (this.audioTrack) await at.sender.replaceTrack(this.audioTrack);
          if (this.videoTrack) await vt.sender.replaceTrack(this.videoTrack);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          backend.sendSignal({ type: 'offer', from: me, to: userId, channelId, sdp: offer.sdp ?? '' });
        } catch (err) {
          console.warn('[call] offer failed', err);
        }
      })();
    }
    this.update({ connection: { ...this.snap.connection, [userId]: 'new' } });
    return peer;
  }

  private closePeer(userId: ID, notify = true) {
    const p = this.peers.get(userId);
    if (!p) return;
    p.pc.onconnectionstatechange = null;
    p.pc.ontrack = null;
    p.pc.onicecandidate = null;
    p.pc.close();
    p.audioEl.srcObject = null;
    this.peers.delete(userId);
    this.analysers.delete(userId);
    if (notify) {
      const streams = { ...this.snap.streams };
      const connection = { ...this.snap.connection };
      delete streams[userId];
      delete connection[userId];
      this.update({ streams, connection });
    }
  }

  private async flushIce(p: Peer) {
    const queued = p.pendingIce.splice(0);
    for (const c of queued) await p.pc.addIceCandidate(c).catch(() => {});
  }

  private async handleSignal(sig: CallSignal) {
    const me = this.me;
    if (!me || sig.to !== me) return;

    if (sig.type === 'decline') {
      if (sig.channelId !== this.snap.channelId) return;
      const name = get().users[sig.from]?.displayName ?? 'They';
      toast(`${name} can't take the call right now`);
      if (this.othersInChannel().length === 0) this.leave();
      return;
    }
    if (sig.channelId !== this.snap.channelId) return;

    let peer = this.peers.get(sig.from);
    try {
      if (sig.type === 'offer') {
        if (peer) {
          // "Glare": both sides sent offers. The higher id keeps its own offer.
          if (peer.pc.signalingState === 'have-local-offer' && me > sig.from) return;
          this.closePeer(sig.from, false);
        }
        peer = this.createPeer(sig.from, false);
        const pc = peer.pc;
        await pc.setRemoteDescription({ type: 'offer', sdp: sig.sdp });
        for (const t of pc.getTransceivers()) {
          t.direction = 'sendrecv';
          if (t.receiver.track.kind === 'audio') {
            peer.audioSender = t.sender;
            await t.sender.replaceTrack(this.audioTrack);
          } else if (t.receiver.track.kind === 'video') {
            peer.videoSender = t.sender;
            await t.sender.replaceTrack(this.videoTrack);
          }
        }
        await this.flushIce(peer);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        backend.sendSignal({ type: 'answer', from: me, to: sig.from, channelId: sig.channelId, sdp: answer.sdp ?? '' });
      } else if (sig.type === 'answer') {
        if (!peer || peer.pc.signalingState !== 'have-local-offer') return;
        await peer.pc.setRemoteDescription({ type: 'answer', sdp: sig.sdp });
        await this.flushIce(peer);
      } else if (sig.type === 'ice') {
        if (!peer) return;
        if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(sig.candidate).catch(() => {});
        else peer.pendingIce.push(sig.candidate);
      }
    } catch (err) {
      console.warn('[call] signalling error', err);
    }
  }

  /** Called with every gateway event. */
  onEvent(e: GatewayEvent) {
    switch (e.t) {
      case 'CALL_SIGNAL':
        void this.handleSignal(e.d);
        return;
      case 'VOICE_STATE_UPDATE': {
        const { userId, state } = e.d;
        if (!this.snap.channelId || userId === this.me) return;
        if (state?.channelId === this.snap.channelId) {
          if (!this.peers.has(userId)) blip(true);
          clearTimeout(this.ringTimeout);
          ringer.stop();
        } else if (this.peers.has(userId)) {
          this.closePeer(userId);
          blip(false);
          // 1:1 / group DM call: when everyone else has hung up, end it for us too.
          const ch = get().channels[this.snap.channelId];
          if (ch && ch.serverId === null && this.othersInChannel().length === 0) {
            toast('Call ended');
            this.leave();
            return;
          }
        }
        this.update({});
        return;
      }
      case 'CHANNEL_DELETE':
        if (e.d.id === this.snap.channelId) this.leave();
        return;
      case 'SERVER_DELETE':
      case 'SERVER_MEMBER_REMOVE': {
        const serverId = e.t === 'SERVER_DELETE' ? e.d.id : e.d.serverId;
        if (e.t === 'SERVER_MEMBER_REMOVE' && e.d.userId !== this.me) return;
        const v = this.me ? get().voice[this.me] : undefined;
        if (this.snap.channelId && v?.serverId === serverId) this.leave();
        return;
      }
      case 'READY':
        // Reconnected mid-call: tell the server we're still here.
        if (this.snap.channelId) this.pushVoiceState();
        return;
    }
  }

  // ── speaking indicator ────────────────────────────────

  private watchSpeaking(userId: ID, stream: MediaStream) {
    if (!this.audioCtx) return;
    try {
      const source = this.audioCtx.createMediaStreamSource(stream);
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      this.analysers.set(userId, { source, analyser, data: new Uint8Array(analyser.fftSize) });
    } catch {
      /* ignore */
    }
  }

  private pollSpeaking() {
    const now = performance.now();
    const speaking: Record<ID, boolean> = {};
    let changed = false;
    for (const [uid, a] of this.analysers) {
      a.analyser.getByteTimeDomainData(a.data);
      let sum = 0;
      for (let i = 0; i < a.data.length; i++) {
        const x = (a.data[i] - 128) / 128;
        sum += x * x;
      }
      const rms = Math.sqrt(sum / a.data.length);
      const selfMuted = uid === this.me && this.snap.muted;
      if (rms > 0.03 && !selfMuted) this.lastLoud.set(uid, now);
      const on = now - (this.lastLoud.get(uid) ?? -1e9) < 300;
      if (on) speaking[uid] = true;
      if (!!this.snap.speaking[uid] !== on) changed = true;
    }
    if (changed) this.update({ speaking });
  }
}

export const callManager = new CallManager();

export function useCall(): CallSnapshot {
  return useSyncExternalStore(callManager.subscribe, callManager.getSnapshot);
}

window.addEventListener('pagehide', () => callManager.leave());

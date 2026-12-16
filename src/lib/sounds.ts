/** Tiny synthesized ringtones so we don't need audio files. */
class Ringer {
  private ctx: AudioContext | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private mode: 'incoming' | 'outgoing' | null = null;

  start(mode: 'incoming' | 'outgoing') {
    if (this.mode === mode) return;
    this.stop();
    this.mode = mode;
    try {
      this.ctx = new AudioContext();
    } catch {
      return;
    }
    const play = () => (mode === 'incoming' ? this.incoming() : this.outgoing());
    play();
    this.timer = setInterval(play, mode === 'incoming' ? 2200 : 3000);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = undefined;
    this.mode = null;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  private tone(freq: number, at: number, dur: number, gain = 0.08) {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const t = ctx.currentTime + at;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private incoming() {
    [0, 0.18, 0.36].forEach((at, i) => this.tone([880, 1175, 1320][i], at, 0.22));
    [0.9, 1.08].forEach((at, i) => this.tone([1320, 1175][i], at, 0.22));
  }

  private outgoing() {
    this.tone(440, 0, 1.2, 0.05);
    this.tone(480, 0, 1.2, 0.05);
  }
}

export const ringer = new Ringer();

/** Short blip for joining/leaving voice. */
export function blip(up: boolean) {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.setValueAtTime(up ? 520 : 780, ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(up ? 780 : 520, ctx.currentTime + 0.12);
    g.gain.setValueAtTime(0.06, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
    osc.connect(g).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.2);
    osc.onended = () => ctx.close().catch(() => {});
  } catch {
    /* no audio */
  }
}

/** Soft two-note ping for a new message notification. */
export function ping() {
  try {
    const ctx = new AudioContext();
    [
      [988, 0],
      [1319, 0.09],
    ].forEach(([freq, at]) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = ctx.currentTime + at;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.05, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    });
    setTimeout(() => void ctx.close().catch(() => {}), 600);
  } catch {
    /* no audio */
  }
}

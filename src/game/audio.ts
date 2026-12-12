// 100% procedural audio (WebAudio). No asset files.

export interface AudioParams {
  throttle: number;
  speed: number; // m/s
  altitude: number; // above ground
  onGround: boolean;
  nearFountain: number; // 0..1
  nearSea: number; // 0..1
  night: number; // 0..1
  active: boolean; // false when paused / menu (ducks engine)
  dt: number;
}

interface Station {
  name: string;
  bpm: number;
  chords: number[][];
  scale: number[];
  beat: boolean;
  melodyP: number;
  wet: number;
}

export const STATIONS: Station[] = [
  {
    name: "Sunny Meadow", bpm: 78, beat: false, melodyP: 0.42, wet: 0.3,
    chords: [[48, 60, 64, 67, 71], [45, 57, 60, 64, 67], [41, 53, 57, 60, 64], [43, 55, 59, 62, 64]],
    scale: [72, 74, 76, 79, 81, 84, 79, 76],
  },
  {
    name: "Cloud Nine (lo-fi)", bpm: 72, beat: true, melodyP: 0.3, wet: 0.35,
    chords: [[38, 50, 53, 57, 60, 64], [43, 53, 55, 59, 64], [36, 48, 52, 55, 59, 62], [45, 52, 55, 59, 62]],
    scale: [69, 72, 74, 76, 79, 81, 76, 74],
  },
  {
    name: "Night Purr", bpm: 60, beat: false, melodyP: 0.22, wet: 0.5,
    chords: [[45, 57, 60, 64, 67], [41, 53, 57, 60, 64], [38, 50, 53, 57, 60], [40, 52, 57, 59, 62]],
    scale: [76, 79, 81, 83, 88, 81, 79, 76],
  },
  { name: "Radio Off", bpm: 60, beat: false, melodyP: 0, wet: 0, chords: [], scale: [] },
];

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

const clearance = "/radio/tower.mp3";
const airborne = "/radio/airborne.mp3";
const alert = "/radio/patrol.mp3";
export const CALLS={clearance:{src:clearance,line:"Whisker Tower to Sunflower Seven. The wind is light. Milo, you are cleared for takeoff."},airborne:{src:airborne,line:"Sunflower Seven is airborne. Give the village a wave for us."},alert:{src:alert,line:"Red alert, Sunflower Seven. Clockwork patrol is airborne. Watch the farm approach."}};
export class AudioEngine {
  ctx: AudioContext | null = null;
  started = false;
  station = 0;
  muted = false;
  private tower: HTMLAudioElement | null = null;
  private fmActive = false;
  towerCall(call: keyof typeof CALLS) {
    this.stopTower();
    if (this.muted || !this.vol.sfx || !this.vol.master) return;
    const a = (this.tower = new Audio(CALLS[call].src));
    a.volume = this.vol.master * this.vol.sfx;
    void a.play().catch(() => {});
  }
  stopTower() {
    this.tower?.pause();
    this.tower = null;
  }
  setFM(playing: boolean) {
    this.fmActive = playing;
    this.setVolumes(this.vol.master, this.vol.music, this.vol.sfx);
  }
  patrolCue(c: "shot" | "rocket" | "hit") {
    if (this.ctx)
      this.tone(
        c === "shot" ? "triangle" : "sawtooth",
        c === "hit" ? 100 : 380,
        c === "shot" ? 160 : 40,
        this.ctx.currentTime,
        c === "shot" ? 0.08 : 0.22,
        0.06,
      );
  }
  vol = { master: 0.8, music: 0.55, sfx: 0.8 };

  private master!: GainNode;
  private musicGain!: GainNode;
  private sfxGain!: GainNode;
  private musicBus!: GainNode;
  private reverbSend!: GainNode;
  private delaySend!: GainNode;
  private noiseBuf!: AudioBuffer;
  private engGain!: GainNode;
  private engFilter!: BiquadFilterNode;
  private osc1!: OscillatorNode;
  private osc2!: OscillatorNode;
  private lfo!: OscillatorNode;
  private lfoGain!: GainNode;
  private washGain!: GainNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private fountGain!: GainNode;
  private seaGain!: GainNode;
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private birdT = 3;
  private smThr = 0;

  start() {
    if (this.started) {
      void this.ctx?.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.started = true;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master = ctx.createGain();
    this.master.gain.value = this.vol.master;
    this.master.connect(comp).connect(ctx.destination);
    this.musicGain = ctx.createGain();
    this.sfxGain = ctx.createGain();
    this.musicGain.gain.value = this.vol.music * 0.5;
    this.sfxGain.gain.value = this.vol.sfx;
    this.musicGain.connect(this.master);
    this.sfxGain.connect(this.master);

    // noise buffer
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // music bus (+reverb + delay)
    this.musicBus = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 2600;
    this.musicBus.connect(lp).connect(this.musicGain);
    const conv = ctx.createConvolver();
    const irLen = ctx.sampleRate * 2.6;
    const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < irLen; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 2.6);
    }
    conv.buffer = ir;
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.3;
    this.reverbSend.connect(conv).connect(this.musicGain);
    const delay = ctx.createDelay(2);
    delay.delayTime.value = 0.42;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const dlp = ctx.createBiquadFilter();
    dlp.type = "lowpass";
    dlp.frequency.value = 1800;
    this.delaySend = ctx.createGain();
    this.delaySend.gain.value = 0.35;
    this.delaySend.connect(delay);
    delay.connect(dlp).connect(fb).connect(delay);
    dlp.connect(this.musicGain);

    // engine
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = "lowpass";
    this.engFilter.frequency.value = 500;
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.osc1 = ctx.createOscillator();
    this.osc1.type = "sawtooth";
    this.osc2 = ctx.createOscillator();
    this.osc2.type = "square";
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    this.osc1.connect(this.engFilter);
    this.osc2.connect(g2).connect(this.engFilter);
    this.engFilter.connect(this.engGain).connect(this.sfxGain);
    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = 20;
    this.lfoGain = ctx.createGain();
    this.lfoGain.gain.value = 0.05;
    this.lfo.connect(this.lfoGain).connect(this.engGain.gain);
    this.osc1.start(); this.osc2.start(); this.lfo.start();

    const noiseSrc = (type: BiquadFilterType, f: number, q: number) => {
      const s = ctx.createBufferSource();
      s.buffer = this.noiseBuf;
      s.loop = true;
      const fl = ctx.createBiquadFilter();
      fl.type = type;
      fl.frequency.value = f;
      fl.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      s.connect(fl).connect(g).connect(this.sfxGain);
      s.start();
      return { g, fl };
    };
    const wash = noiseSrc("bandpass", 700, 0.8);
    this.washGain = wash.g;
    const wind = noiseSrc("bandpass", 500, 0.6);
    this.windGain = wind.g;
    this.windFilter = wind.fl;
    this.fountGain = noiseSrc("lowpass", 1400, 0.4).g;
    this.seaGain = noiseSrc("lowpass", 520, 0.5).g;
    this.setStation(this.station);
  }

  setVolumes(master: number, music: number, sfx: number) {
    this.vol = { master, music, sfx };if(this.tower)this.tower.volume=this.muted?0:master*sfx;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : master, t, 0.05);
    this.musicGain.gain.setTargetAtTime(this.fmActive?0:music * 0.5, t, 0.05);
    this.sfxGain.gain.setTargetAtTime(sfx, t, 0.05);
  }
  setMuted(m: boolean) {
    this.muted = m;
    this.setVolumes(this.vol.master, this.vol.music, this.vol.sfx);
  }

  // ---------------------------------------------------------------- music
  setStation(i: number) {
    this.station = ((i % STATIONS.length) + STATIONS.length) % STATIONS.length;
    if (!this.ctx) return;
    if (this.timer) window.clearInterval(this.timer);
    this.timer = null;
    const st = STATIONS[this.station];
    this.reverbSend.gain.setTargetAtTime(st.wet, this.ctx.currentTime, 0.2);
    if (!st.chords.length) return;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.15;
    this.timer = window.setInterval(() => this.schedule(), 40);
  }

  private schedule() {
    const ctx = this.ctx;
    if (!ctx) return;
    const st = STATIONS[this.station];
    const stepDur = 60 / st.bpm / 2;
    while (this.nextTime < ctx.currentTime + 0.25) {
      const t = this.nextTime;
      const n = this.step;
      const bar = Math.floor(n / 8) % st.chords.length;
      const chord = st.chords[bar];
      if (n % 8 === 0) {
        chord.forEach((m, k) => this.pad(m, t + k * 0.03, stepDur * 8 * 1.05));
        if (st.beat) this.kick(t);
      }
      if (st.beat) {
        if (n % 8 === 4) this.kick(t);
        if (n % 8 === 2 || n % 8 === 6) this.snare(t);
        this.hat(t, n % 2 ? 0.04 : 0.07);
        if (n % 8 === 0 || n % 8 === 3 || n % 8 === 5) this.bassNote(chord[0], t, stepDur * 2.5);
      } else if (n % 8 === 0) this.bassNote(chord[0], t, stepDur * 6);
      if (Math.random() < st.melodyP && n % 2 === 0 || (n % 8 === 3 && Math.random() < st.melodyP)) {
        const note = st.scale[Math.floor(Math.random() * st.scale.length)];
        this.pluck(note, t, stepDur * 3);
      }
      this.nextTime += stepDur * (st.beat && n % 2 ? 1.12 : 1) * (st.beat && n % 2 === 0 ? 0.9 : 1); // swing
      this.step++;
    }
  }

  private env(g: GainNode, t: number, a: number, peak: number, d: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  private pad(m: number, t: number, dur: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    this.env(g, t, 0.6, 0.05, dur);
    for (const [type, mult, det] of [["triangle", 1, -4], ["sine", 2, 3]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = mtof(m) * mult;
      o.detune.value = det;
      o.connect(g);
      o.start(t);
      o.stop(t + dur + 0.7);
    }
    g.connect(this.musicBus);
    g.connect(this.reverbSend);
  }
  private pluck(m: number, t: number, dur: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = "triangle";
    o.frequency.value = mtof(m);
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(3200, t);
    f.frequency.exponentialRampToValueAtTime(500, t + dur);
    const g = ctx.createGain();
    this.env(g, t, 0.008, 0.16, dur);
    o.connect(f).connect(g);
    g.connect(this.musicBus);
    g.connect(this.delaySend);
    g.connect(this.reverbSend);
    o.start(t);
    o.stop(t + dur + 0.2);
  }
  private bassNote(m: number, t: number, dur: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = mtof(m);
    const g = ctx.createGain();
    this.env(g, t, 0.02, 0.2, dur);
    o.connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + dur + 0.1);
  }
  private kick(t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    const g = ctx.createGain();
    this.env(g, t, 0.002, 0.4, 0.22);
    o.connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + 0.3);
  }
  private noiseHit(t: number, dur: number, f: number, type: BiquadFilterType, peak: number, bus: AudioNode) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const fl = ctx.createBiquadFilter();
    fl.type = type;
    fl.frequency.value = f;
    const g = ctx.createGain();
    this.env(g, t, 0.002, peak, dur);
    s.connect(fl).connect(g).connect(bus);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }
  private snare(t: number) { this.noiseHit(t, 0.16, 1800, "bandpass", 0.14, this.musicBus); }
  private hat(t: number, v: number) { this.noiseHit(t, 0.05, 7000, "highpass", v, this.musicBus); }

  // ---------------------------------------------------------------- per frame
  update(p: AudioParams) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const dt = Math.min(p.dt, 0.1);
    this.smThr += (p.throttle - this.smThr) * Math.min(1, dt * 3);
    const r = Math.min(1, 0.15 + this.smThr * 0.75 + p.speed / 300);
    const f1 = 42 + r * 70;
    this.osc1.frequency.setTargetAtTime(f1, t, 0.08);
    this.osc2.frequency.setTargetAtTime(f1 * 1.503, t, 0.08);
    this.lfo.frequency.setTargetAtTime(9 + r * 30, t, 0.1);
    this.engFilter.frequency.setTargetAtTime(260 + r * 900, t, 0.1);
    const eng = p.active ? 0.09 + this.smThr * 0.11 : 0.02;
    this.engGain.gain.setTargetAtTime(eng, t, 0.1);
    this.lfoGain.gain.setTargetAtTime(eng * 0.5, t, 0.1);
    this.washGain.gain.setTargetAtTime(p.active ? this.smThr * 0.05 + 0.004 : 0, t, 0.15);
    const w = Math.min(1, p.speed / 75);
    this.windGain.gain.setTargetAtTime(p.active ? w * w * 0.2 : 0, t, 0.2);
    this.windFilter.frequency.setTargetAtTime(300 + w * 1200, t, 0.2);
    this.fountGain.gain.setTargetAtTime(p.active ? p.nearFountain * 0.16 : 0, t, 0.3);
    this.seaGain.gain.setTargetAtTime(p.active ? p.nearSea * 0.14 : 0, t, 0.4);
    // birds
    this.birdT -= dt;
    if (this.birdT <= 0) {
      this.birdT = 2 + Math.random() * 5;
      if (p.active && p.night < 0.5 && p.altitude < 90) this.chirp(0.04 + (1 - p.altitude / 90) * 0.06);
    }
  }

  private chirp(vol: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const n = 2 + Math.floor(Math.random() * 3);
    const base = 2400 + Math.random() * 1600;
    for (let i = 0; i < n; i++) {
      const t = t0 + i * 0.11;
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(base, t);
      o.frequency.exponentialRampToValueAtTime(base * (1.2 + Math.random() * 0.4), t + 0.07);
      const g = ctx.createGain();
      this.env(g, t, 0.01, vol, 0.08);
      o.connect(g).connect(this.sfxGain);
      o.start(t);
      o.stop(t + 0.12);
    }
  }

  // ---------------------------------------------------------------- SFX
  private tone(type: OscillatorType, f0: number, f1: number, t: number, dur: number, vol: number, bus: AudioNode | null = null) {
    const ctx = this.ctx;
    if (!ctx) return;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    this.env(g, t, 0.005, vol, dur);
    o.connect(g).connect(bus ?? this.sfxGain);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  meow() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const base = 520 + Math.random() * 140;
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(base * 0.8, t);
    o.frequency.linearRampToValueAtTime(base * 1.7, t + 0.14);
    o.frequency.linearRampToValueAtTime(base * 1.15, t + 0.5);
    const vib = ctx.createOscillator();
    vib.frequency.value = 7;
    const vg = ctx.createGain();
    vg.gain.value = 14;
    vib.connect(vg).connect(o.frequency);
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 3.5;
    f.frequency.setValueAtTime(700, t);
    f.frequency.linearRampToValueAtTime(1900, t + 0.16);
    f.frequency.linearRampToValueAtTime(900, t + 0.55);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.55, t + 0.05);
    g.gain.linearRampToValueAtTime(0.4, t + 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    o.connect(f).connect(g).connect(this.sfxGain);
    o.start(t); vib.start(t);
    o.stop(t + 0.65); vib.stop(t + 0.65);
  }
  chime(n = 0) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const root = 79 + (n % 8);
    [0, 4, 7, 12].forEach((s, i) => this.tone("sine", mtof(root + s), mtof(root + s), t + i * 0.07, 0.45, 0.16));
  }
  fish() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone("sine", 520, 1100, t, 0.1, 0.2);
    this.tone("triangle", 900, 1500, t + 0.07, 0.12, 0.12);
  }
  jingle() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [72, 76, 79, 84, 88].forEach((m, i) => {
      this.tone("triangle", mtof(m), mtof(m), t + i * 0.09, 0.5, 0.16);
      this.tone("sine", mtof(m + 12), mtof(m + 12), t + i * 0.09, 0.4, 0.05);
    });
  }
  click() { if (this.ctx) this.tone("square", 900, 600, this.ctx.currentTime, 0.05, 0.06); }
  whoosh() { if (this.ctx) this.noiseHit(this.ctx.currentTime, 0.9, 900, "bandpass", 0.12, this.sfxGain); }
  bump() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noiseHit(t, 0.3, 380, "lowpass", 0.5, this.sfxGain);
    this.tone("sine", 140, 50, t, 0.25, 0.5);
  }
  splash() { if (this.ctx) this.noiseHit(this.ctx.currentTime, 0.7, 1700, "bandpass", 0.28, this.sfxGain); }
  squeak() { if (this.ctx) this.noiseHit(this.ctx.currentTime, 0.12, 2600, "highpass", 0.14, this.sfxGain); }
  honk(vol = 0.2) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone("square", 410, 405, t, 0.22, vol * 0.5);
    this.tone("square", 520, 515, t, 0.22, vol * 0.5);
  }

  // ---------------------------------------------------------------- WAR SFX
  boom(vol = 0.6, big = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noiseHit(t, big ? 1.5 : 0.8, big ? 260 : 520, "lowpass", 0.75 * vol, this.sfxGain);
    this.noiseHit(t + 0.02, 0.35, 1800, "bandpass", 0.25 * vol, this.sfxGain);
    this.tone("sine", big ? 90 : 130, 32, t, big ? 1.1 : 0.6, 0.7 * vol);
  }
  thunder() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.4;
    this.noiseHit(t, 2.4, 160, "lowpass", 0.8, this.sfxGain);
    this.tone("sine", 70, 28, t, 1.8, 0.5);
  }
  gun(vol = 0.2) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noiseHit(t, 0.05, 2400, "bandpass", 0.22 * vol, this.sfxGain);
    this.tone("square", 220, 90, t, 0.05, 0.08 * vol);
  }
  flakCue(vol = 0.3) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noiseHit(t, 0.12, 900, "bandpass", 0.35 * vol, this.sfxGain);
    this.tone("sawtooth", 180, 60, t, 0.1, 0.12 * vol);
  }
  zap(vol = 0.3) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone("sawtooth", 1500, 200, t, 0.18, 0.18 * vol);
    this.noiseHit(t, 0.15, 3800, "highpass", 0.2 * vol, this.sfxGain);
  }
  /** Radar contact ping. level 0 = new contact, 1 = threat, 2 = missile / boss alarm. */
  radarPing(level = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (level === 0) {
      this.tone("sine", 1320, 1320, t, 0.16, 0.1);
      this.tone("sine", 1980, 1980, t + 0.09, 0.2, 0.07);
    } else if (level === 1) {
      this.tone("triangle", 880, 880, t, 0.12, 0.13);
      this.tone("triangle", 880, 880, t + 0.17, 0.12, 0.13);
    } else {
      for (let i = 0; i < 3; i++) this.tone("square", 1180, 1180, t + i * 0.13, 0.09, 0.1);
    }
  }
  whistle(vol = 0.2) {
    if (!this.ctx) return;
    this.tone("sine", 1500, 380, this.ctx.currentTime, 1.1, 0.12 * vol);
  }
  powerup() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [76, 80, 83, 88, 92].forEach((m, i) => this.tone("square", mtof(m), mtof(m), t + i * 0.055, 0.2, 0.07));
  }
  alarm() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) this.tone("sawtooth", 620, 420, t + i * 0.42, 0.38, 0.12);
  }
  hurt() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noiseHit(t, 0.25, 700, "lowpass", 0.5, this.sfxGain);
    this.tone("square", 180, 70, t, 0.2, 0.18);
  }
  coin() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone("square", 1318, 1318, t, 0.06, 0.07);
    this.tone("square", 1760, 1760, t + 0.06, 0.14, 0.07);
  }
  build() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noiseHit(t, 0.1, 500, "lowpass", 0.5, this.sfxGain);
    this.tone("triangle", 160, 120, t + 0.1, 0.12, 0.3);
    this.tone("triangle", 420, 840, t + 0.24, 0.25, 0.14);
  }

  dispose() {
    this.stopTower();
    if (this.timer) window.clearInterval(this.timer);
    try { this.osc1?.stop(); this.osc2?.stop(); this.lfo?.stop(); } catch { /* already stopped */ }
    void this.ctx?.close();
    this.ctx = null;
    this.started = false;
  }
}

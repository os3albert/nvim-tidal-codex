import { mini } from "@strudel/mini";

export const rate = 44100;
const tau = 2 * Math.PI;
const drums = ["bd", "sd", "hh", "oh", "cp", "kick", "snare", "clap"];
const waves = ["sine", "square", "triangle", "sawtooth"];
function pitch(value) {
  const n = String(value)
    .toLowerCase()
    .match(/^([a-g])([#bs]?)(-?\d)$/);
  const midi = n
    ? 12 * (Number(n[3]) + 1) +
      "c d ef g a b".indexOf(n[1]) +
      (n[2] === "b" ? -1 : n[2] ? 1 : 0)
    : Number(value);
  if (!(midi >= 0 && midi <= 127)) throw Error("Nota sconosciuta: " + value);
  return 440 * 2 ** ((midi - 69) / 12);
}

function events(clip, bar, length) {
  const list = [];
  for (const h of clip.p.queryArc(bar, bar + 1)) {
    if (!h.hasOnset()) continue;
    const name =
      clip.kind === "note"
        ? clip.s
        : Array.isArray(h.value)
          ? h.value.join(":")
          : h.value;
    const pcm = clip.bank.get(name);
    if (!pcm && !waves.includes(name) && !drums.includes(name))
      throw Error("Suono non disponibile: " + name);
    const hz = clip.speed * (clip.kind === "note" ? pitch(h.value) : 220);
    const start = Math.floor((+h.whole.begin - bar) * length);
    const dur = Math.min(8, ((+h.whole.end - h.whole.begin) * length) / rate);
    list.push({
      start,
      name,
      hz,
      dur,
      pcm,
      speed: pcm && clip.kind === "note" ? hz / 261.625565 : clip.speed,
    });
    if (list.length > 512) throw Error("Oltre 512 eventi per ciclo");
  }
  return list.sort((a, b) => a.start - b.start);
}
function compile(track, bank) {
  let p = mini(track.pattern);
  const clip = {
    bank,
    kind: track.kind,
    gain: 1,
    pan: 0.5,
    speed: 1,
    lpf: 18000,
    delay: 0,
    s: "sine",
    label: track.pattern.match(/[a-zA-Z]+/)?.[0] ?? "rest",
  };
  for (const [k, v] of track.ops) {
    if (k === "fast" || k === "slow") p = p[k](+v);
    else if (k === "rev") p = p.rev();
    else if (k === "s") clip.s = JSON.parse(v);
    else clip[k] = +v;
  }
  clip.p = p;
  if (track.kind === "note") clip.label = clip.s;
  events(clip, 0, rate);
  return clip;
}
function voice(v, age) {
  const t = age / rate,
    u = t * v.speed;
  if (v.pcm) {
    const x = age * v.speed;
    const i = Math.floor(x);
    if (i >= v.pcm.length) return null;
    return v.pcm[i] * (1 - (x - i)) + (v.pcm[i + 1] ?? 0) * (x - i);
  }
  const noise = () => 2 * Math.random() - 1;
  switch (v.name) {
    case "kick":
    case "bd":
      return u > 0.55
        ? null
        : Math.sin(tau * (49 * u + 2.9 * (1 - Math.exp(-45 * u)))) *
            Math.exp(-10 * u);
    case "snare":
    case "sd":
      return u > 0.33
        ? null
        : (noise() * 0.78 + Math.sin(1170 * u) * 0.4) * Math.exp(-16 * u);
    case "cp":
    case "clap":
      return u > 0.32
        ? null
        : noise() * 0.75 * Math.exp(-20 * (u < 0.036 ? u % 0.012 : u - 0.036));
    case "hh":
    case "oh":
      return u > 0.4
        ? null
        : noise() * 0.36 * Math.exp(-(v.name === "hh" ? 70 : 14) * u);
    default: {
      if (t > v.dur) return null;
      const phase = (t * v.hz) % 1;
      const signal =
        v.name === "square"
          ? phase < 0.5
            ? 1
            : -1
          : v.name === "triangle"
            ? 4 * Math.abs(phase - 0.5) - 1
            : v.name === "sawtooth"
              ? 2 * phase - 1
              : Math.sin(tau * phase);
      return (
        signal *
        0.52 *
        Math.min(1, t * 150, (v.dur - t) * 22) *
        Math.exp((-1.6 * t) / v.dur)
      );
    }
  }
}

class Channel {
  constructor(id) {
    Object.assign(this, {
      id,
      volume: 1,
      pan: 0,
      mute: false,
      solo: false,
      cutoff: 20000,
      send: 0,
      scene: 0,
    });
    this.reset();
  }
  reset() {
    this.echo = new Float32Array(rate * 2);
    this.head = 0;
    this.low = 0;
    this.voices = [];
  }
  begin(scenes, bar, length) {
    const c = scenes[this.scene].tracks[this.id];
    this.clip = c;
    this.list = c ? events(c, bar, length) : [];
    this.next = 0;
  }
  mix(left, right, offset, count, pos, length, audible) {
    const c = this.clip;
    if (!c || !audible) {
      this.voices.length = 0;
      this.peak = 0;
      this.wave = [];
      return;
    }
    const a = 1 - Math.exp((-tau * Math.min(c.lpf, this.cutoff)) / rate);
    const pan = (Math.max(0, Math.min(1, c.pan + this.pan)) * Math.PI) / 2;
    const l = Math.cos(pan),
      r = Math.sin(pan);
    const delay = Math.round((length * 3) / 16),
      buf = this.echo;
    const wet = Math.min(1, c.delay + this.send);
    const wave = [];
    let peak = 0;
    for (let i = 0; i < count; i++) {
      const now = pos + i;
      while (
        this.next < this.list.length &&
        this.list[this.next].start <= now
      ) {
        const v = this.list[this.next++];
        if (v.start === now) {
          if (this.voices.length >= 64) this.voices.shift();
          this.voices.push(v);
        }
      }
      let x = 0;
      for (let j = this.voices.length - 1; j >= 0; j--) {
        const v = this.voices[j],
          sample = voice(v, now - v.start);
        if (sample === null) this.voices.splice(j, 1);
        else x += sample;
      }
      this.low += a * (x - this.low);
      const tail = buf[(this.head + buf.length - delay) % buf.length];
      buf[this.head] = this.low + tail * 0.42;
      this.head = (this.head + 1) % buf.length;
      const out = (this.low + tail * wet) * this.volume * c.gain;
      peak = Math.max(peak, Math.abs(out));
      if (i % 8 === 0) wave.push(Math.round(out * 100));
      left[offset + i] += out * l;
      right[offset + i] += out * r;
    }
    this.peak = peak;
    this.wave = wave;
  }
}
export class Session {
  constructor(bank = new Map()) {
    this.bank = bank;
    this.channels = [];
    this.bpm = 120;
    this.master = 0.82;
    this.stop();
  }
  stop() {
    this.playing = false;
    this.pos = 0;
    this.bar = 0;
    this.pending = {};
    this.order = [];
    this.nextBpm = null;
    this.nextScore = null;
    for (const ch of this.channels) ch.reset();
  }
  load(score) {
    const scenes = score.scenes.map(({ name, tracks }) => ({
      name,
      tracks: Object.fromEntries(
        Object.entries(tracks).map(([id, t]) => [id, compile(t, this.bank)]),
      ),
    }));
    this.nextScore = scenes;
    if (this.order.length && this.order.some((i) => !scenes[i]))
      this.order = [];
    if (score.bpm) this.nextBpm = score.bpm;
    this.pending = {};
    this.playing = true;
  }
  launch(scene, id) {
    if (this.nextScore) throw Error("Attendi il cambio di battuta");
    if (!this.scenes?.[scene]) throw Error("Scena mancante");
    this.order = [];
    for (const ch of this.channels)
      if (!id || ch.id === id) this.pending[ch.id] = scene;
    this.playing = true;
  }
  arrange(order) {
    if (this.nextScore) throw Error("Attendi il cambio di battuta");
    if (!order.length || order.some((i) => !this.scenes?.[i]))
      throw Error("Sequenza non valida");
    this.pending = {};
    this.order = order;
    this.first = this.bar + (this.pos ? 1 : 0);
    this.playing = true;
  }
  begin() {
    if (this.nextScore) {
      this.scenes = this.nextScore;
      this.nextScore = null;
      const ids = new Set(
        this.scenes.flatMap((s) => Object.keys(s.tracks).map(Number)),
      );
      this.channels = [...ids]
        .sort((a, b) => a - b)
        .map((id) => this.channels.find((c) => c.id === id) ?? new Channel(id));
      for (const ch of this.channels) if (!this.scenes[ch.scene]) ch.scene = 0;
    }
    this.bpm = this.nextBpm ?? this.bpm;
    this.nextBpm = null;
    this.length = Math.round((240 * rate) / this.bpm);
    for (const ch of this.channels) {
      const scene = this.order.length
        ? this.order[(this.bar - this.first) % this.order.length]
        : this.pending[ch.id];
      if (scene !== undefined && scene !== ch.scene) {
        ch.reset();
        ch.scene = scene;
      }
      ch.begin(this.scenes, this.bar, this.length);
    }
    this.pending = {};
  }
  render(left, right) {
    left.fill(0);
    right.fill(0);
    if (!this.playing) return;
    for (let offset = 0; offset < left.length;) {
      if (!this.pos) this.begin();
      const count = Math.min(this.length - this.pos, left.length - offset);
      const solo = this.channels.some((c) => c.solo);
      for (const c of this.channels)
        c.mix(
          left,
          right,
          offset,
          count,
          this.pos,
          this.length,
          !c.mute && (!solo || c.solo),
        );
      offset += count;
      this.pos += count;
      if (this.pos === this.length) {
        for (const c of this.channels)
          for (const v of c.voices) v.start -= this.length;
        this.pos = 0;
        this.bar++;
      }
    }
    for (let i = 0; i < left.length; i++) {
      left[i] = Math.tanh(left[i] * this.master);
      right[i] = Math.tanh(right[i] * this.master);
    }
  }
  state() {
    return {
      playing: this.playing,
      bpm: this.nextBpm ?? this.bpm,
      bar: this.bar + 1,
      phase: this.pos / (this.length || 1),
      master: this.master,
      queued: !!this.nextScore,
      order: this.order.map((i) => i + 1),
      scenes: this.scenes?.map((s) => s.name) ?? [],
      channels: this.channels.map(
        ({
          id,
          scene,
          clip,
          mute,
          solo,
          volume,
          pan,
          send,
          cutoff,
          peak,
          wave,
        }) => ({
          id,
          scene,
          queued: this.pending[id] ?? -1,
          label: clip?.label ?? "—",
          mute,
          solo,
          volume,
          pan,
          send,
          cutoff,
          peak: this.playing ? peak : 0,
          wave: this.playing ? wave : [],
          slots: this.scenes.map((s) => !!s.tracks[id]),
        }),
      ),
    };
  }
}

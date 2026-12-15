export type DeckId = 'A' | 'B';
export type EqBand = 'low' | 'mid' | 'high';
export interface DeckSnapshot {
  title: string | null; duration: number; position: number; playing: boolean; loading: boolean;
  rate: number; bpm: number | null; volume: number; eq: Record<EqBand, number>; filter: number;
  cues: (number | null)[]; loop: { start: number; end: number; beats: number } | null; peaks: number[]; level: number;
}
export interface MixerSnapshot { A: DeckSnapshot; B: DeckSnapshot; crossfader: number; master: number; level: number }
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
export function equalPowerGains(value: number): [number, number] {
  const x = clamp(value, 0, 1); return [Math.cos(x * Math.PI / 2), Math.sin(x * Math.PI / 2)];
}
const empty = (): DeckSnapshot => ({ title: null, duration: 0, position: 0, playing: false, loading: false, rate: 1, bpm: null, volume: .8, eq: { low: 0, mid: 0, high: 0 }, filter: 0, cues: [null, null, null, null], loop: null, peaks: [], level: 0 });
interface Voice { source: AudioBufferSourceNode; gain: GainNode }
interface Deck { state: DeckSnapshot; buffer: AudioBuffer | null; start: number; loadToken: number; playToken: number; voice: Voice | null; nodes?: { eq: Record<EqBand, BiquadFilterNode>; lowpass: BiquadFilterNode; highpass: BiquadFilterNode; volume: GainNode; cross: GainNode; meter: AnalyserNode } }
/** Deterministic, original synthesized material; no external samples or licensed recordings. */
export function generatePracticeBuffer(context: Pick<BaseAudioContext, 'createBuffer' | 'sampleRate'>, id: DeckId): AudioBuffer {
  const bpm = id === 'A' ? 120 : 126, beat = 60 / bpm, duration = beat * 16;
  const buffer = context.createBuffer(2, Math.ceil(context.sampleRate * duration), context.sampleRate);
  let noise = 173;
  for (let i = 0; i < buffer.length; i++) {
    const t = i / context.sampleRate, phase = t % beat, eighth = t % (beat / 2);
    noise = (Math.imul(noise, 1664525) + 1013904223) | 0;
    const kick = Math.sin(2 * Math.PI * (48 * phase + 9 * (1 - Math.exp(-phase * 32)))) * Math.exp(-phase * 15) * .48;
    const hat = noise / 2147483648 * Math.exp(-eighth * 100) * .08;
    const frequency = (id === 'A' ? 110 : 146.832) * [1, 1, 1.5, 1.25][Math.floor(t / (beat * 4)) % 4];
    const bass = Math.sin(2 * Math.PI * frequency * t) * Math.sin(Math.PI * Math.min(phase / beat, 1)) ** 2 * .17;
    const edge = Math.min(1, t / .006, (duration - t) / .006);
    const value = (kick + hat + bass) * Math.max(0, edge);
    buffer.getChannelData(0)[i] = value; buffer.getChannelData(1)[i] = value;
  }
  return buffer;
}
function peaks(buffer: AudioBuffer): number[] {
  const result = new Array<number>(240).fill(0);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) { const bucket = Math.min(239, Math.floor(i * 240 / data.length)); result[bucket] = Math.max(result[bucket], Math.abs(data[i])); }
  }
  return result;
}
/** Inject a native context for offline render tests; no production globals or debug bridge needed. */
export class DjAudioEngine {
  private context?: AudioContext;
  private output?: GainNode;
  private meter?: AnalyserNode;
  private disposed = false;
  private crossfader = 0;
  private master = .7;
  private retiring = new Set<Voice>();
  private decks: Record<DeckId, Deck> = { A: this.deck(), B: this.deck() };
  constructor(private readonly factory: () => AudioContext = () => new AudioContext({ latencyHint: 'interactive' })) {}
  private deck(): Deck { return { state: empty(), buffer: null, start: 0, loadToken: 0, playToken: 0, voice: null }; }
  private ensure(): AudioContext {
    if (this.disposed) throw new Error('DJ Studio has closed.');
    if (this.context) return this.context;
    const context = this.factory(); this.context = context;
    this.output = context.createGain(); this.output.gain.value = this.master;
    this.meter = context.createAnalyser(); this.meter.fftSize = 256;
    this.output.connect(this.meter); this.meter.connect(context.destination);
    for (const id of ['A', 'B'] as const) {
      const d = this.decks[id], eq = { low: context.createBiquadFilter(), mid: context.createBiquadFilter(), high: context.createBiquadFilter() };
      eq.low.type = 'lowshelf'; eq.low.frequency.value = 250; eq.mid.type = 'peaking'; eq.mid.frequency.value = 1000; eq.mid.Q.value = .7; eq.high.type = 'highshelf'; eq.high.frequency.value = 4000;
      const lowpass = context.createBiquadFilter(), highpass = context.createBiquadFilter();
      lowpass.type = 'lowpass'; highpass.type = 'highpass'; lowpass.Q.value = .707; highpass.Q.value = .707;
      const volume = context.createGain(), cross = context.createGain(), meter = context.createAnalyser(); meter.fftSize = 256;
      eq.low.connect(eq.mid); eq.mid.connect(eq.high); eq.high.connect(lowpass); lowpass.connect(highpass); highpass.connect(volume); volume.connect(cross); cross.connect(meter); meter.connect(this.output);
      d.nodes = { eq, lowpass, highpass, volume, cross, meter };
      volume.gain.value = d.state.volume; cross.gain.value = equalPowerGains(this.crossfader)[id === 'A' ? 0 : 1];
      for (const band of ['low', 'mid', 'high'] as const) eq[band].gain.value = d.state.eq[band];
      this.filter(d);
    }
    return context;
  }
  private ramp(param: AudioParam, value: number) { const now = this.context!.currentTime; param.cancelScheduledValues(now); param.setValueAtTime(param.value, now); param.linearRampToValueAtTime(value, now + .012); }
  private position(d: Deck): number {
    let p = d.state.position + (d.state.playing ? Math.max(0, (this.context?.currentTime ?? 0) - d.start) * d.state.rate : 0);
    const loop = d.state.loop;
    if (loop && p >= loop.end) p = loop.start + (p - loop.start) % (loop.end - loop.start);
    return clamp(p, 0, d.state.duration);
  }
  private level(meter?: AnalyserNode): number { if (!meter || this.disposed) return 0; const data = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(data); let sum = 0; for (const v of data) sum += v * v; return Math.min(1, Math.sqrt(sum / data.length)); }
  getSnapshot(): MixerSnapshot {
    const snapshot = (id: DeckId): DeckSnapshot => { const d = this.decks[id]; return { ...d.state, position: this.position(d), eq: { ...d.state.eq }, cues: [...d.state.cues], loop: d.state.loop ? { ...d.state.loop } : null, peaks: d.state.peaks, level: d.state.playing ? this.level(d.nodes?.meter) : 0 }; };
    return { A: snapshot('A'), B: snapshot('B'), crossfader: this.crossfader, master: this.master, level: this.level(this.meter) };
  }
  async loadFile(id: DeckId, file: File): Promise<void> {
    await this.load(id, file.name, async context => { if (file.size > 80 * 1024 * 1024) throw new Error('Choose audio smaller than 80 MB.'); const bytes = await file.arrayBuffer(); return context.decodeAudioData(bytes); });
  }
  async loadPractice(id: DeckId): Promise<void> { await this.load(id, id === 'A' ? 'Practice A · Midnight pulse' : 'Practice B · Amber groove', async context => generatePracticeBuffer(context, id), id === 'A' ? 120 : 126); }
  private async load(id: DeckId, title: string, decode: (context: AudioContext) => Promise<AudioBuffer>, bpm: number | null = null) {
    const context = this.ensure(), d = this.decks[id], token = ++d.loadToken; this.pause(id); d.state.loading = true;
    try { const buffer = await decode(context); if (this.disposed || d.loadToken !== token) return; if (!Number.isFinite(buffer.duration) || buffer.duration <= 0 || buffer.duration > 900) throw new Error('Choose audio lasting up to 15 minutes.'); d.buffer = buffer; d.state = { ...d.state, title, duration: buffer.duration, position: 0, cues: [null, null, null, null], loop: bpm === null ? null : { start: 0, end: buffer.duration, beats: 16 }, bpm, peaks: peaks(buffer) }; }
    catch (error) { if (!this.disposed && d.loadToken === token) throw error; }
    finally { if (!this.disposed && d.loadToken === token) d.state.loading = false; }
  }
  async play(id: DeckId): Promise<void> {
    if (this.disposed) return;
    const d = this.decks[id]; if (!d.buffer || d.state.loading || d.state.playing) return;
    const context = this.ensure(), token = ++d.playToken;
    await context.resume(); if (this.disposed || token !== d.playToken || !d.buffer || d.state.loading) return;
    if (d.state.position >= d.state.duration) d.state.position = d.state.loop?.start ?? 0;
    this.start(d);
  }
  private start(d: Deck) {
    const context = this.context!, source = context.createBufferSource(), gain = context.createGain(); source.buffer = d.buffer; source.playbackRate.value = d.state.rate;
    if (d.state.loop) { source.loop = true; source.loopStart = d.state.loop.start; source.loopEnd = d.state.loop.end; }
    gain.gain.value = 0; source.connect(gain); gain.connect(d.nodes!.eq.low);
    const voice = { source, gain }; d.voice = voice; d.start = context.currentTime; d.state.playing = true;
    source.onended = () => { source.disconnect(); gain.disconnect(); this.retiring.delete(voice); if (d.voice === voice) { d.state.position = this.position(d); d.state.playing = false; d.voice = null; } };
    source.start(context.currentTime, d.state.position); this.ramp(gain.gain, 1);
  }
  private halt(d: Deck) {
    d.state.position = this.position(d); d.state.playing = false;
    const voice = d.voice; d.voice = null;
    if (voice) { this.retiring.add(voice); this.ramp(voice.gain.gain, 0); voice.source.stop(this.context!.currentTime + .015); }
  }
  pause(id: DeckId): void { const d = this.decks[id]; ++d.playToken; this.halt(d); }
  stop(id: DeckId): void { this.pause(id); this.decks[id].state.position = this.decks[id].state.loop?.start ?? 0; }
  stopAll(): void { this.stop('A'); this.stop('B'); }
  seek(id: DeckId, seconds: number): void { const d = this.decks[id], playing = d.state.playing; this.halt(d); d.state.position = clamp(seconds, 0, d.state.duration); if (d.state.loop && (d.state.position < d.state.loop.start || d.state.position >= d.state.loop.end)) d.state.loop = null; if (playing && d.state.position < d.state.duration) this.start(d); }
  setRate(id: DeckId, rate: number): void { const d = this.decks[id]; d.state.position = this.position(d); d.start = this.context?.currentTime ?? 0; d.state.rate = clamp(rate, .84, 1.16); if (d.voice) d.voice.source.playbackRate.setValueAtTime(d.state.rate, this.context!.currentTime); }
  setBpm(id: DeckId, bpm: number | null): void { this.decks[id].state.bpm = bpm === null ? null : clamp(bpm, 40, 240); }
  setVolume(id: DeckId, value: number): void { const d = this.decks[id]; d.state.volume = clamp(value, 0, 1); if (d.nodes) this.ramp(d.nodes.volume.gain, d.state.volume); }
  setEq(id: DeckId, band: EqBand, value: number): void { const d = this.decks[id]; d.state.eq[band] = clamp(value, -12, 12); if (d.nodes) this.ramp(d.nodes.eq[band].gain, d.state.eq[band]); }
  private filter(d: Deck) { if (!d.nodes) return; const value = d.state.filter, max = Math.min(20000, this.context!.sampleRate * .49); this.ramp(d.nodes.lowpass.frequency, value < 0 ? max * (180 / max) ** -value : max); this.ramp(d.nodes.highpass.frequency, value > 0 ? 20 * (Math.min(8000, max) / 20) ** value : 20); }
  setFilter(id: DeckId, value: number): void { const d = this.decks[id]; d.state.filter = clamp(value, -1, 1); this.filter(d); }
  setCue(id: DeckId, index: number): void { if (Number.isInteger(index) && index >= 0 && index < 4 && this.decks[id].buffer) this.decks[id].state.cues[index] = this.position(this.decks[id]); }
  jumpCue(id: DeckId, index: number): void { const cue = this.decks[id].state.cues[index]; if (typeof cue === 'number') this.seek(id, cue); }
  clearCue(id: DeckId, index: number): void { if (Number.isInteger(index) && index >= 0 && index < 4) this.decks[id].state.cues[index] = null; }
  setLoop(id: DeckId, beats: number | null): void {
    const d = this.decks[id]; if (beats !== null && (![1, 2, 4, 8].includes(beats) || !d.state.bpm || !d.buffer)) return;
    const playing = d.state.playing; this.halt(d);
    if (beats === null) d.state.loop = null;
    else { const start = d.state.position, end = Math.min(d.state.duration, start + beats * 60 / d.state.bpm!); d.state.loop = end - start > .01 ? { start, end, beats } : null; }
    if (playing) this.start(d);
  }
  setCrossfader(value: number): void { this.crossfader = clamp(value, 0, 1); const gains = equalPowerGains(this.crossfader); for (const [i, id] of (['A', 'B'] as const).entries()) if (this.decks[id].nodes) this.ramp(this.decks[id].nodes!.cross.gain, gains[i]); }
  setMaster(value: number): void { this.master = clamp(value, 0, 1); if (this.output) this.ramp(this.output.gain, this.master); }
  dispose(): void {
    if (this.disposed) return; this.stopAll(); this.disposed = true;
    for (const voice of this.retiring) { voice.source.onended = null; voice.source.disconnect(); voice.gain.disconnect(); } this.retiring.clear();
    for (const d of Object.values(this.decks)) { ++d.loadToken; d.buffer = null; d.state = empty(); if (d.nodes) { for (const n of Object.values(d.nodes.eq)) n.disconnect(); for (const n of [d.nodes.lowpass, d.nodes.highpass, d.nodes.volume, d.nodes.cross, d.nodes.meter]) n.disconnect(); } d.nodes = undefined; }
    this.output?.disconnect(); this.meter?.disconnect(); if (this.context) void this.context.close().catch(() => {});
  }
}

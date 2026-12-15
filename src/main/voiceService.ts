import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { dirname, join } from "node:path";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { initialVoiceState, voiceRequestSchema, type VoiceRequest, type VoiceState } from "../shared/voice";

type Worker = Pick<ChildProcessWithoutNullStreams, "stdin" | "stdout" | "stderr" | "on" | "kill"> & Partial<Pick<ChildProcessWithoutNullStreams, "pid" | "exitCode" | "killed">>;
type PendingRequest = {
  id: number;
  action: "detect" | "listen" | "wake" | "test-wake" | "speak";
  stage: number;
  timer?: ReturnType<typeof setTimeout>;
  resolve: (state: VoiceState) => void;
};

export class VoiceService {
  private state: VoiceState = { ...initialVoiceState };
  private worker: Worker | null = null;
  private pending: PendingRequest | null = null;
  private nextId = 0;
  constructor(private readonly options: {
    scriptPath: string;
    publish: (state: VoiceState) => void;
    platform?: string;
    launch?: () => Worker;
    runtimeDir?: string;
    bundledRuntimeDir?: string;
    pythonPath?: string;
  }) {}

  getSnapshot(): VoiceState { return { ...this.state }; }

  stop(reason = ""): VoiceState {
    this.discardWorker();
    this.finish(reason.slice(0, 500), true, "idle");
    return this.getSnapshot();
  }

  private set(patch: Partial<VoiceState>): void {
    this.state = { ...this.state, ...patch };
    this.options.publish(this.getSnapshot());
  }

  private finish(error = "", cancelled = false, phase: "idle" | "error" = error ? "error" : "idle"): void {
    const pending = this.pending;
    this.pending = null;
    clearTimeout(pending?.timer);
    this.set({ phase, error, inputLevel: 0, ...(cancelled ? { transcript: "", confidence: 0 } : {}) });
    pending?.resolve(this.getSnapshot());
  }

  private discardWorker(): void {
    const worker = this.worker;
    this.worker = null;
    if (!worker) return;
    // Speech playback can be a child process, so killing Python alone is insufficient.
    if (worker.pid && worker.exitCode === null && !worker.killed) {
      try {
        const stopper = spawn(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), ["/PID", String(worker.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
        stopper.on("error", () => worker.kill());
        stopper.on("close", code => { if (code !== 0) worker.kill(); });
      } catch { worker.kill(); }
    } else worker.kill();
  }

  private fail(error: string): void {
    this.discardWorker();
    this.finish(error, true);
  }

  private armTimeout(ms: number): void {
    const pending = this.pending;
    if (!pending) return;
    clearTimeout(pending.timer);
    pending.timer = setTimeout(() => {
      if (this.pending === pending) this.fail("Speech timed out. Check the microphone and try again.");
    }, ms);
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const installed = this.options.runtimeDir ?? join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "WallTouch", "voice-runtime", "assistant-v1");
    const bundle = this.options.bundledRuntimeDir;
    const runtimeDir = bundle && existsSync(join(bundle, "python", "python.exe")) ? bundle : installed;
    const overlay = runtimeDir === installed ? [] : ["--voice-overlay", join(installed, "tts")];
    const worker = this.options.launch?.() ?? spawn(
      this.options.pythonPath ?? join(runtimeDir, "python", "python.exe"),
      ["-B", "-u", join(dirname(this.options.scriptPath), "assistant.py"), "--runtime", runtimeDir, ...overlay],
      { windowsHide: true, stdio: "pipe" }
    );
    this.worker = worker;
    let buffer = "";
    worker.stdout.setEncoding("utf8");
    worker.stdout.on("data", (chunk: string) => {
      if (this.worker !== worker) return;
      buffer += chunk;
      let end: number;
      while ((end = buffer.indexOf("\n")) >= 0) {
        if (end > 16_384) { this.fail("Invalid speech response."); return; }
        const line = buffer.slice(0, end).trim();
        buffer = buffer.slice(end + 1);
        if (!line) continue;
        let message: unknown;
        try { message = JSON.parse(line); } catch { this.fail("Invalid speech response."); return; }
        if (!message || typeof message !== "object" || Array.isArray(message)) { this.fail("Invalid speech response."); return; }
        this.receive(message as Record<string, unknown>);
        if (this.worker !== worker) return;
      }
      if (buffer.length > 16_384) this.fail("Invalid speech response.");
    });
    worker.stderr.resume();
    worker.on("error", () => {
      if (this.worker === worker) this.fail("Local voice could not start. Check that the voice runtime is installed.");
    });
    worker.on("close", () => {
      if (this.worker !== worker) return;
      this.worker = null;
      if (this.pending) this.finish("Local voice stopped unexpectedly. Check your microphone.", true);
    });
    worker.stdin.on("error", () => {
      if (this.worker === worker) this.fail("Speech input could not start.");
    });
    return worker;
  }

  private receive(message: Record<string, unknown>): void {
    const pending = this.pending;
    if (!pending || message.id !== pending.id) return;
    if (typeof message.error === "string" && message.error) { this.fail(message.error.slice(0, 500)); return; }
    const patch: Partial<VoiceState> = {};
    if (pending.action === "speak" && message.phase === "speaking") this.armTimeout(120_000);
    if (typeof message.available === "boolean") {
      patch.available = message.available;
      patch.error = message.available ? "" : "Local speech is unavailable. Check the voice runtime installation.";
    }
    if (typeof message.recognizer === "string") patch.recognizer = message.recognizer.slice(0, 150);
    if (typeof message.inputReady === "boolean") {
      patch.inputReady = message.inputReady;
      if (!message.inputReady) patch.error = "The microphone could not be opened. Check Windows Sound settings and microphone access.";
    }
    if (pending.action === "test-wake" && typeof message.wakeMatched === "boolean") {
      patch.wakeMatched = message.wakeMatched;
      if (typeof message.wakePeak === "number" && Number.isFinite(message.wakePeak)) patch.wakePeak = Math.max(0, Math.min(1, message.wakePeak));
    }
    if (typeof message.voiceName === "string") patch.voiceName = message.voiceName.slice(0, 120);
    if (typeof message.outputName === "string") patch.outputName = message.outputName.slice(0, 200);
    if (typeof message.inputName === "string") patch.inputName = message.inputName.slice(0, 200);
    if (message.signalQuality === "silent" || message.signalQuality === "quiet" || message.signalQuality === "good" || message.signalQuality === "clipping") patch.signalQuality = message.signalQuality;
    if (typeof message.inputLevel === "number" && Number.isFinite(message.inputLevel)) patch.inputLevel = Math.max(0, Math.min(1, message.inputLevel));
    if (message.phase === "wake" && (pending.action === "wake" || pending.action === "test-wake") && pending.stage < 1) {
      pending.stage = 1;
      if (pending.action === "test-wake") this.armTimeout(25_000);
      else clearTimeout(pending.timer);
      patch.phase = "wake";
      patch.available = true;
    }
    if (message.phase === "listening" && (pending.action === "listen" || pending.action === "wake") && pending.stage < 2) {
      pending.stage = 2;
      this.armTimeout(25_000);
      patch.phase = "listening";
      patch.available = true;
    }
    if (message.phase === "transcribing" && (pending.action === "listen" || pending.action === "wake") && pending.stage < 3) {
      pending.stage = 3;
      this.armTimeout(60_000);
      patch.phase = "transcribing";
      patch.available = true;
    }
    if (typeof message.transcript === "string" && typeof message.confidence === "number" && Number.isFinite(message.confidence)) {
      patch.transcript = message.transcript.slice(0, 2000);
      patch.confidence = Math.max(0, Math.min(1, message.confidence));
    }
    if (Object.keys(patch).length) this.set(patch);
    if (message.done === true) this.finish(this.state.error);
  }

  async run(raw: VoiceRequest): Promise<VoiceState> {
    const request = voiceRequestSchema.parse(raw);
    if (request.action === "stop") return this.stop();
    if (request.action === "settings" || request.action === "install") throw new Error("Settings belongs to the trusted shell handler.");
    if (this.pending) throw new Error("Voice is busy. Stop listening before starting another operation.");
    if ((this.options.platform ?? process.platform) !== "win32") {
      this.set({ phase: "error", available: false, error: "Local speech is available in the Windows app." });
      return this.getSnapshot();
    }
    const action = request.action;
    this.set({ phase: action === "speak" ? "speaking" : "starting", error: "", inputLevel: 0, ...(action === "speak" ? {} : { transcript: "", confidence: 0, signalQuality: undefined, wakeMatched: undefined, wakePeak: undefined }) });
    return new Promise(resolve => {
      const id = ++this.nextId;
      this.pending = { id, action, stage: 0, resolve };
      this.armTimeout(request.action === "speak" ? 120_000 : 30_000);
      try { this.ensureWorker().stdin.write(JSON.stringify({ id, ...request }) + "\n"); }
      catch { this.fail("Local voice is unavailable. Check that the voice runtime is installed."); }
    });
  }
}

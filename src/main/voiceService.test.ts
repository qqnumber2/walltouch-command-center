// @vitest-environment node
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { VoiceService } from "./voiceService";
import { registerVoiceIpc } from "./voiceIpc";
import { initialVoiceState } from "../shared/voice";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));

function makeWorker() {
  const worker = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn() });
  const requests: Array<{ id: number; action: string; text?: string; natural?: boolean }> = [];
  worker.stdin.on("data", chunk => requests.push(JSON.parse(String(chunk))));
  return { worker, requests, emit: (value: Record<string, unknown>) => worker.stdout.write(JSON.stringify({ id: requests.at(-1)?.id, ...value }) + "\n") };
}
const services: VoiceService[] = [];
function fixture() {
  const first = makeWorker(); const second = makeWorker();
  const publish = vi.fn(); const launch = vi.fn().mockReturnValueOnce(first.worker).mockReturnValueOnce(second.worker);
  const service = new VoiceService({ scriptPath: "trusted.ps1", platform: "win32", publish, launch });
  services.push(service);
  return { ...first, second, publish, launch, service };
}
afterEach(() => { for (const service of services.splice(0)) service.stop(); vi.useRealTimers(); vi.clearAllMocks(); vi.unstubAllEnvs(); });

it("completes requests on done and reuses the warm worker with increasing request ids", async () => {
  const f = fixture(); expect(f.launch).not.toHaveBeenCalled();
  const detection = f.service.run({ action: "detect" });
  expect(f.worker.stdin.writableEnded).toBe(false);
  expect(f.requests).toEqual([{ id: 1, action: "detect" }]);
  f.emit({ available: true, recognizer: "Local English", inputReady: true, inputName: "EMEET OfficeCore M0 Plus", done: true });
  expect(await detection).toMatchObject({ phase: "idle", available: true, inputReady: true, inputName: "EMEET OfficeCore M0 Plus" });
  const listening = f.service.run({ action: "listen" });
  expect(f.requests[1]).toEqual({ id: 2, action: "listen" });
  f.emit({ phase: "listening" }); f.emit({ transcript: "Open calendar", confidence: .98, done: true });
  expect(await listening).toMatchObject({ phase: "idle", transcript: "Open calendar", confidence: .98 });
  expect(f.launch).toHaveBeenCalledTimes(1); expect(f.worker.kill).not.toHaveBeenCalled();
});
it("stops capture immediately, clears its transcript and launches a fresh worker for the next request", async () => {
  const f = fixture(); const pending = f.service.run({ action: "wake" }); f.emit({ phase: "wake" });
  f.service.stop(); f.emit({ transcript: "Turn all lights off", confidence: 1, done: true });
  expect(await pending).toMatchObject({ transcript: "", phase: "idle" }); expect(f.worker.kill).toHaveBeenCalledTimes(1);
  const next = f.service.run({ action: "listen" });
  f.worker.emit("close", 1); f.emit({ error: "Old process", done: true });
  expect(f.service.getSnapshot().phase).toBe("starting");
  f.second.emit({ transcript: "Open tasks", confidence: 1, done: true });
  expect((await next).transcript).toBe("Open tasks");
});
it("stops an idle warm worker and also stops active speech", async () => {
  const f = fixture(); const detection = f.service.run({ action: "detect" }); f.emit({ done: true });
  await detection; f.service.stop(); expect(f.worker.kill).toHaveBeenCalledTimes(1);
  const speech = f.service.run({ action: "speak", text: "Good morning" });
  expect(f.second.requests[0]).toEqual({ id: 2, action: "speak", text: "Good morning" });
  f.service.stop(); expect((await speech).phase).toBe("idle"); expect(f.second.worker.kill).toHaveBeenCalledTimes(1);
});
it("rejects overlapping requests instead of queueing audio commands", async () => {
  const f = fixture(); const pending = f.service.run({ action: "listen" });
  await expect(f.service.run({ action: "speak", text: "Hello" })).rejects.toThrow("busy");
  expect(f.requests).toHaveLength(1); f.service.stop(); await pending;
});
it("ignores missing and stale request ids, including late transcripts from the previous action", async () => {
  const f = fixture(); const first = f.service.run({ action: "detect" }); f.emit({ done: true }); await first;
  const pending = f.service.run({ action: "wake" });
  f.emit({ id: 1, transcript: "Old command", confidence: 1, done: true });
  f.emit({ id: undefined, phase: "listening", transcript: "Unidentified", confidence: 1 });
  expect(f.service.getSnapshot()).toMatchObject({ phase: "starting", transcript: "" });
  f.emit({ phase: "wake" }); expect(f.service.getSnapshot().phase).toBe("wake"); f.service.stop(); await pending;
});
it("times out startup and discards its worker", async () => {
  vi.useFakeTimers(); const f = fixture(); const pending = f.service.run({ action: "listen" });
  await vi.advanceTimersByTimeAsync(30_000); expect((await pending).error).toContain("timed out");
  expect(f.worker.kill).toHaveBeenCalledTimes(1);
});
it("keeps wake listening indefinitely after readiness but bounds speech capture after wake", async () => {
  vi.useFakeTimers(); const f = fixture(); const pending = f.service.run({ action: "wake" }); f.emit({ phase: "wake" });
  await vi.advanceTimersByTimeAsync(120_000); expect(f.service.getSnapshot().phase).toBe("wake");
  f.emit({ phase: "listening" }); await vi.advanceTimersByTimeAsync(25_000); expect((await pending).phase).toBe("error");
});
it("allows bounded local model processing after audio capture", async () => {
  vi.useFakeTimers(); const f = fixture(); const pending = f.service.run({ action: "listen" });
  f.emit({ phase: "transcribing" }); await vi.advanceTimersByTimeAsync(31_000);
  expect(f.service.getSnapshot().phase).toBe("transcribing");
  f.emit({ transcript: "Open calendar", confidence: .9, done: true }); expect((await pending).transcript).toBe("Open calendar");
});
it("does not let repeated phase updates extend a stalled operation forever", async () => {
  vi.useFakeTimers(); const f = fixture(); const pending = f.service.run({ action: "listen" }); f.emit({ phase: "transcribing" });
  await vi.advanceTimersByTimeAsync(59_000); f.emit({ phase: "transcribing" });
  await vi.advanceTimersByTimeAsync(1_000); expect((await pending).error).toContain("timed out");
});
it.each(["{invalid}\n", "null\n", "[1,2]\n", "x".repeat(16_385)])("fails malformed or oversized worker output without leaving capture running (%#)", async output => {
  const f = fixture(); const pending = f.service.run({ action: "listen" }); f.worker.stdout.write(output);
  expect((await pending).error).toContain("Invalid speech response"); expect(f.worker.kill).toHaveBeenCalledTimes(1);
});
it("parses fragmented and multiple messages without dropping a valid completion", async () => {
  const f = fixture(); const pending = f.service.run({ action: "listen" });
  f.worker.stdout.write('{"id":1,"phase":"listen');
  f.worker.stdout.write('ing"}\n{"id":1,"transcript":"Open tasks","confidence":1,"done":true}\n');
  expect((await pending).transcript).toBe("Open tasks");
});
it.each(["error", "close", "stdin"])("settles the pending operation when the worker fails through %s", async event => {
  const f = fixture(); const pending = f.service.run({ action: "listen" });
  if (event === "stdin") f.worker.stdin.emit("error", new Error("broken pipe"));
  else f.worker.emit(event, event === "close" ? 0 : new Error("spawn error"));
  expect(await pending).toMatchObject({ phase: "error", transcript: "" });
});
it("returns device errors and rejects command injection payloads", async () => {
  const f = fixture(); const pending = f.service.run({ action: "listen" }); f.emit({ error: "Microphone disconnected", done: true });
  expect((await pending).error).toBe("Microphone disconnected");
  await expect(f.service.run({ action: "listen", script: "unexpected" } as never)).rejects.toThrow();
});
it("authorizes the shell before validation and never sends untrusted input to a worker", async () => {
  let handler: (...args: unknown[]) => Promise<unknown> = async () => {};
  const run = vi.fn(); const trust = vi.fn(() => { throw new Error("Untrusted"); });
  const dispose = registerVoiceIpc({ ipcMain: { handle: (_channel, fn) => { handler = fn as never; }, removeHandler: vi.fn() }, trust, service: { run, stop: vi.fn(), getSnapshot: () => initialVoiceState } as never, openSettings: vi.fn(), installRuntime: vi.fn() });
  await expect(handler({}, { action: "listen" })).rejects.toThrow("Untrusted"); expect(run).not.toHaveBeenCalled();
  trust.mockImplementation(() => undefined as never);
  await expect(handler({}, { action: "listen" }, {})).rejects.toThrow("one payload");
  await expect(handler({}, { action: "speak", text: "hello", command: "extra" })).rejects.toThrow(); dispose();
});

it("forwards bounded input levels and clears the meter when capture ends", async () => {
  const f = fixture(); const pending = f.service.run({ action: "listen" });
  f.emit({ inputLevel: .42 }); expect(f.service.getSnapshot()).toHaveProperty("inputLevel", .42);
  f.emit({ inputLevel: 2 }); expect(f.service.getSnapshot()).toHaveProperty("inputLevel", 1);
  f.emit({ inputLevel: -1 }); expect(f.service.getSnapshot()).toHaveProperty("inputLevel", 0);
  f.emit({ inputLevel: .4 }); f.emit({ done: true });
  expect(await pending).toHaveProperty("inputLevel", 0);
  const next = f.service.run({ action: "wake" }); f.emit({ inputLevel: .8 }); f.service.stop();
  expect(await next).toHaveProperty("inputLevel", 0);
});

it("preserves the idle Windows-stop reason so the UI can disable wake rearming", async () => {
  const f = fixture(); const pending = f.service.run({ action: "wake" });
  f.service.stop("Microphone stopped by Windows.");
  expect(await pending).toMatchObject({ phase: "idle", error: "Microphone stopped by Windows.", transcript: "" });
});
it("accepts a batch of level events larger than one message without growing the buffered line", async () => {
  const f = fixture(); const pending = f.service.run({ action: "wake" });
  f.worker.stdout.write('{"id":1,"inputLevel":0.4}\n'.repeat(1_000));
  expect(f.service.getSnapshot()).toMatchObject({ phase: "starting", inputLevel: .4, error: "" });
  f.emit({ done: true }); await pending;
});
it("launches the installed persistent Python runtime without writing bytecode into packaged resources", async () => {
  vi.stubEnv("LOCALAPPDATA", "C:/test-local");
  const f = makeWorker(); vi.mocked(spawn).mockReturnValueOnce(f.worker as never);
  const service = new VoiceService({ scriptPath: join("C:/app", "resources", "voice", "voice.ps1"), platform: "win32", publish: vi.fn() }); services.push(service);
  const pending = service.run({ action: "detect" });
  expect(spawn).toHaveBeenCalledWith(join("C:/test-local", "WallTouch", "voice-runtime", "assistant-v1", "python", "python.exe"),
    ["-B", "-u", join("C:/app", "resources", "voice", "assistant.py"), "--runtime", join("C:/test-local", "WallTouch", "voice-runtime", "assistant-v1")], { windowsHide: true, stdio: "pipe" });
  f.emit({ done: true }); await pending;
});
it("kills the owned worker process tree on Stop and falls back if taskkill fails", async () => {
  const f = fixture(); Object.assign(f.worker, { pid: 12345, exitCode: null, killed: false });
  const stopper = new EventEmitter(); vi.mocked(spawn).mockReturnValueOnce(stopper as never);
  const pending = f.service.run({ action: "speak", text: "Hello" }); f.service.stop();
  expect(spawn).toHaveBeenCalledWith(expect.stringContaining("taskkill.exe"), ["/PID", "12345", "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  expect((await pending).phase).toBe("idle"); stopper.emit("close", 1); expect(f.worker.kill).toHaveBeenCalledTimes(1);
});

it.each([undefined, false, true])("delivers voice selection %s only to the local worker", async natural => {
  const f = fixture();
  const pending = f.service.run({ action: "speak", text: "Hello", natural });
  expect(f.requests[0]).toMatchObject({ action: "speak", text: "Hello" });
  expect(f.requests[0].natural).toBe(natural);
  f.emit({ voiceName: "Ryan · local", done: true });
  expect((await pending).voiceName).toBe("Ryan · local");
});

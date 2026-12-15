import { mkdir, readFile, rm } from "node:fs/promises";
import { dirname } from "node:path";
import writeFileAtomic from "write-file-atomic";
import { routineConfig, routineRequest, spokenRoutineName, type RoutineRequest, type RoutineState } from "../shared/alexaRoutines";

interface Encryption {
  isAvailable(): boolean | Promise<boolean>;
  encrypt(text: string): Promise<Uint8Array>;
  decrypt(data: Uint8Array): Promise<string>;
}
export class AlexaRoutines {
  private queue = Promise.resolve();
  constructor(private file: string, private encryption: Encryption, private fetcher: typeof fetch = fetch) {}
  run(raw: RoutineRequest): Promise<RoutineState> {
    const request = routineRequest.parse(raw);
    const operation = this.queue.then(() => this.apply(request));
    this.queue = operation.then(() => undefined, () => undefined);
    return operation;
  }
  private async read() {
    let bytes: Buffer;
    try { bytes = await readFile(this.file); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw new Error("Alexa settings could not be read.", { cause: error }); }
    try { return routineConfig.parse(JSON.parse(await this.encryption.decrypt(bytes))); }
    catch { throw new Error("Alexa settings could not be unlocked. Disconnect Alexa and connect again."); }
  }
  private async apply(request: RoutineRequest): Promise<RoutineState> {
    if (request.action === "forget") {
      await rm(this.file, { force: true });
      return { configured: false, routines: [], message: "Alexa disconnected." };
    }
    const saved = await this.read();
    if (request.action === "get") return { configured: !!saved, routines: saved?.routines ?? [], message: "" };
    if (request.action === "save") {
      const token = request.token ?? saved?.token;
      if (!token) throw new Error("Enter your Voice Monkey API token.");
      if (!await this.encryption.isAvailable()) throw new Error("Windows credential encryption is unavailable.");
      const config = routineConfig.parse({ token, routines: request.routines });
      const encrypted = await this.encryption.encrypt(JSON.stringify(config));
      await mkdir(dirname(this.file), { recursive: true });
      await writeFileAtomic(this.file, Buffer.from(encrypted), { mode: 0o600 });
      return { configured: true, routines: config.routines, message: "Alexa routines saved." };
    }
    if (request.action !== "run" || !saved) throw new Error("Connect an Alexa routine in JARVIS first.");
    const routine = saved.routines.find(item => spokenRoutineName(item.name) === spokenRoutineName(request.name));
    if (!routine) throw new Error("I couldn't find that Alexa routine. Use a name saved in JARVIS.");
    let accepted = false;
    try {
      const response = await this.fetcher("https://api-v3.voicemonkey.io/trigger", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(9000),
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + saved.token },
        body: JSON.stringify({ device: routine.device })
      });
      accepted = response.ok && (await response.json()).success === true;
    } catch { /* A timed-out request may already have reached Alexa. Never repeat it automatically. */ }
    if (!accepted) throw new Error("I couldn't confirm that Alexa received the routine. Check the device before trying again.");
    return { configured: true, routines: saved.routines, message: `I sent your ${routine.name} routine to Alexa.` };
  }
}

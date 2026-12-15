import { createSocket } from "node:dgram";
import { networkInterfaces } from "node:os";
import { isIP } from "node:net";
import { readFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import writeFileAtomic from "write-file-atomic";
import WebSocket from "ws";
import { z } from "zod";
import { tvKeySchema, type TvKey, type TvStatus, type TvRemoteApi } from "../shared/tvRemote";

const tvMac = "44:5C:E9:E0:08:6E";
const tvName = "[TV] Samsung Q90 Series (85)";
const empty = z.strictObject({});
const keyRequest = z.strictObject({ key: tvKeySchema });
const identity = z.object({ device: z.object({ wifiMac: z.string(), modelName: z.string() }) });

export function matchesTvIdentity(value: unknown): boolean {
  const parsed = identity.safeParse(value);
  return parsed.success && parsed.data.device.wifiMac.toUpperCase() === tvMac
    && parsed.data.device.modelName === "QN85Q90TAFXZA";
}

export async function openMirrorPicker(open: (uri: string) => Promise<void>, platform = process.platform): Promise<void> {
  if (platform !== "win32") throw new Error("Screen mirroring requires Windows.");
  await open("ms-settings-connectabledevices:devicediscovery");
}

interface IpcRegistrar {
  handle(name: string, handler: (event: { sender: { id: number } }, ...args: unknown[]) => unknown): void;
}
export function registerTvRemoteIpc(ipc: IpcRegistrar, shellId: () => number | undefined, api: TvRemoteApi): void {
  for (const channel of ["tv:status", "tv:connect", "tv:key", "tv:mirror"]) {
    ipc.handle(channel, (event, ...args) => {
      if (shellId() === undefined || event.sender.id !== shellId()) throw new Error("Untrusted TV IPC sender");
      if (args.length !== 1) throw new Error("Exactly one envelope is required");
      if (channel === "tv:key") return api.sendTvKey(keyRequest.parse(args[0]).key);
      empty.parse(args[0]);
      if (channel === "tv:mirror") return api.mirrorDisplay();
      if (channel === "tv:connect") return api.connectTvRemote();
      return api.getTvStatus();
    });
  }
}

interface TokenStorage {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

/** The renderer never supplies hosts, URLs, credentials or arbitrary remote keys. */
export class SamsungRemote {
  private host = "192.168.1.162";
  private socket: WebSocket | null = null;
  private connecting: Promise<TvStatus> | null = null;
  private ready = false;
  private token: string | undefined;
  private loadedToken = false;
  constructor(private readonly tokenPath: string, private readonly encryption: TokenStorage) {}

  async getStatus(): Promise<TvStatus> {
    if (this.ready && this.socket?.readyState === WebSocket.OPEN) return { online: true, connected: true, name: tvName };
    const online = await this.verify(this.host);
    return { online, connected: false, name: tvName };
  }

  private async verify(host: string): Promise<boolean> {
    if (isIP(host) !== 4) return false;
    try {
      const response = await fetch(`http://${host}:8001/api/v2/`, { redirect: "error", signal: AbortSignal.timeout(1800) });
      return response.ok && matchesTvIdentity(await response.json());
    } catch { return false; }
  }

  private async findTv(): Promise<void> {
    if (await this.verify(this.host)) return;
    const hosts = await discoverSamsungHosts();
    for (const host of hosts) {
      if (await this.verify(host)) { this.host = host; return; }
    }
    throw new Error("TV not found. Turn on your Samsung Q90 and connect it to the same Wi-Fi, then retry.");
  }

  connect(): Promise<TvStatus> {
    if (this.ready && this.socket?.readyState === WebSocket.OPEN) return this.getStatus();
    if (this.connecting) return this.connecting;
    this.connecting = this.open().finally(() => { this.connecting = null; });
    return this.connecting;
  }

  private async open(): Promise<TvStatus> {
    await this.findTv();
    if (!this.loadedToken) {
      this.loadedToken = true;
      try {
        if (this.encryption.isEncryptionAvailable()) this.token = this.encryption.decryptString(await readFile(this.tokenPath));
      } catch { /* Missing or Windows-user-bound token: request TV permission again. */ }
    }
    this.socket?.terminate();
    const query = new URLSearchParams({ name: Buffer.from("WallTouch Remote").toString("base64") });
    if (this.token) query.set("token", this.token);
    // Samsung TVs use self-signed certificates. Scope the exception to this verified TV socket only.
    const socket = new WebSocket(`wss://${this.host}:8002/api/v2/channels/samsung.remote.control?${query}`, {
      rejectUnauthorized: false, handshakeTimeout: 5000, maxPayload: 64 * 1024, perMessageDeflate: false
    });
    this.socket = socket;
    this.ready = false;
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (message: string): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.ready = false;
        socket.terminate();
        reject(new Error(message));
      };
      const timer = setTimeout(() => fail("TV permission timed out. Select Allow on the TV, then press Connect remote again."), 45000);
      socket.on("error", () => fail("Could not connect to the TV. Check that it is on and on the same Wi-Fi."));
      socket.on("close", () => {
        if (this.socket === socket) this.ready = false;
        fail("TV connection closed. Press Connect remote to try again.");
      });
      socket.on("message", (buffer) => {
        if (settled) return;
        let message: { event?: string; data?: { token?: string } };
        try { message = JSON.parse(buffer.toString()) as typeof message; } catch { return; }
        if (message.event === "ms.channel.unauthorized") {
          this.token = undefined;
          fail("TV permission denied. Allow WallTouch Remote in the TV's device connection settings, then retry.");
        }
        if (message.event !== "ms.channel.connect") return;
        settled = true;
        clearTimeout(timer);
        this.ready = true;
        const token = message.data?.token;
        if (typeof token === "string" && /^\d{1,32}$/.test(token)) {
          this.token = token;
          void this.saveToken(token).catch(() => { /* Session stays usable; next launch may require pairing. */ });
        }
        resolve({ online: true, connected: true, name: tvName });
      });
    });
  }

  private async saveToken(token: string): Promise<void> {
    if (!this.encryption.isEncryptionAvailable()) return;
    await mkdir(dirname(this.tokenPath), { recursive: true });
    await writeFileAtomic(this.tokenPath, this.encryption.encryptString(token));
  }

  async sendKey(key: TvKey): Promise<void> {
    tvKeySchema.parse(key);
    if (!this.ready || this.socket?.readyState !== WebSocket.OPEN) throw new Error("Remote disconnected. Press Connect remote first.");
    const socket = this.socket;
    await new Promise<void>((resolve, reject) => socket.send(JSON.stringify({
      method: "ms.remote.control", params: { Cmd: "Click", DataOfCmd: key, Option: "false", TypeOfRemote: "SendRemoteKey" }
    }), error => error ? reject(new Error("The TV command could not be sent. Reconnect the remote.")) : resolve()));
  }

  dispose(): void { this.ready = false; this.socket?.terminate(); this.socket = null; }
}

async function discoverSamsungHosts(): Promise<string[]> {
  const addresses = Object.values(networkInterfaces()).flatMap(entries => entries ?? [])
    .filter(entry => entry.family === "IPv4" && !entry.internal && !entry.address.startsWith("169.254."));
  const found = new Set<string>();
  await Promise.all(addresses.map(address => new Promise<void>(resolve => {
    const socket = createSocket("udp4");
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { socket.close(); } catch { /* Binding may have failed. */ }
      resolve();
    };
    const timer = setTimeout(finish, 2400);
    socket.on("error", finish);
    socket.on("message", (data, peer) => {
      // Probe only respondents on the interface's local subnet. Ignore advertised URLs.
      const octets = (value: string): number[] => value.split(".").map(Number);
      const mask = octets(address.netmask), local = octets(address.address), remote = octets(peer.address);
      if (found.size < 16 && remote.every((v, i) => (v & mask[i]) === (local[i] & mask[i]))
        && /samsung/i.test(data.toString())) found.add(peer.address);
    });
    socket.bind(0, address.address, () => {
      socket.setMulticastInterface(address.address);
      socket.send(Buffer.from('M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 1\r\nST: urn:schemas-upnp-org:device:MediaRenderer:1\r\n\r\n'), 1900, "239.255.255.250", error => { if (error) finish(); });
    });
  })));
  return [...found];
}

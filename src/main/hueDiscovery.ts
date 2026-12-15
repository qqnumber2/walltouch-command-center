import { createSocket } from "node:dgram";
import { request as nodeHttpsRequest } from "node:https";
import type { TLSSocket } from "node:tls";
import { hueBridgeCandidateSchema, type HueBridgeCandidate } from "../shared/hue";
import type { HuePeerIdentity } from "./hueTransport";

const HUE_MDNS_SERVICE = "_hue._tcp.local.";
const HUE_DISCOVERY_BROKER = "https://discovery.meethue.com/";
const HUE_MDNS_ADDRESS = "224.0.0.251";
const HUE_MDNS_PORT = 5353;
const DEFAULT_MDNS_WINDOW_MS = 1_500;
const DEFAULT_BROKER_TIMEOUT_MS = 2_500;
const MAX_CONFIG_BODY_BYTES = 65_536;

export type HueDiscoveryFetch = (input: string, init?: { readonly signal?: AbortSignal }) => Promise<Response>;
export type HueMdnsQuery = (service: string, signal: AbortSignal) => Promise<readonly Buffer[]>;

export interface HueManualBridgeInspection {
  readonly config: unknown;
  readonly certificateBridgeId: string;
  readonly peerFingerprint256: string;
}

export interface HueManualBridgeInspectionInput {
  readonly address: string;
  readonly port: number;
  readonly path: "/api/config";
  readonly signal: AbortSignal;
}

export type HueManualBridgeInspector = (input: HueManualBridgeInspectionInput) => Promise<HueManualBridgeInspection>;

export interface HueManualAddressValidation {
  readonly candidate: HueBridgeCandidate;
  readonly peer: HuePeerIdentity;
}

export interface HueDiscovery {
  discover(signal: AbortSignal): Promise<readonly HueBridgeCandidate[]>;
  validateManualAddress(address: string, signal: AbortSignal): Promise<HueManualAddressValidation>;
}

export interface LocalHueDiscoveryOptions {
  readonly fetch?: HueDiscoveryFetch;
  readonly queryMdns?: HueMdnsQuery;
  readonly mdnsWindowMs?: number;
  readonly brokerTimeoutMs?: number;
  readonly inspectManualBridge?: HueManualBridgeInspector;
}

/** Local-first Hue discovery. Network boundaries are injectable for deterministic tests. */
export class LocalHueDiscovery implements HueDiscovery {
  private readonly fetch: HueDiscoveryFetch;
  private readonly queryMdns: HueMdnsQuery;
  private readonly brokerTimeoutMs: number;
  private readonly inspectManualBridge: HueManualBridgeInspector;

  constructor(options: LocalHueDiscoveryOptions = {}) {
    this.fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.queryMdns = options.queryMdns ?? createMdnsQuery(options.mdnsWindowMs ?? DEFAULT_MDNS_WINDOW_MS);
    this.brokerTimeoutMs = options.brokerTimeoutMs ?? DEFAULT_BROKER_TIMEOUT_MS;
    this.inspectManualBridge = options.inspectManualBridge ?? inspectManualBridgeWithHttps;
  }

  async discover(signal: AbortSignal): Promise<readonly HueBridgeCandidate[]> {
    throwIfAborted(signal);
    let local: HueBridgeCandidate[] = [];
    try {
      local = parseHueMdns(await withAbort(this.queryMdns(HUE_MDNS_SERVICE, signal), signal));
    } catch {
      throwIfAborted(signal);
    }
    throwIfAborted(signal);
    if (local.length > 0) return deduplicateCandidates(local);

    try {
      const broker = await withTimeout(
        (brokerSignal) => this.loadBroker(brokerSignal),
        signal,
        this.brokerTimeoutMs
      );
      return deduplicateCandidates(broker);
    } catch {
      throwIfAborted(signal);
      return [];
    }
  }

  async validateManualAddress(address: string, signal: AbortSignal): Promise<HueManualAddressValidation> {
    throwIfAborted(signal);
    const normalizedAddress = address.trim();
    const inspection = await withAbort(this.inspectManualBridge({
      address: normalizedAddress,
      port: 443,
      path: "/api/config",
      signal
    }), signal);
    const raw = inspection.config;
    if (!isRecord(raw)) throw new Error("Hue bridge configuration is invalid.");
    const id = normalizeBridgeId(raw.bridgeid);
    if (!id) throw new Error("Hue bridge configuration did not contain a bridge ID.");
    if (normalizeBridgeId(inspection.certificateBridgeId) !== id) {
      throw new Error("Hue bridge certificate identity did not match /api/config.");
    }
    if (!normalizeFingerprint(inspection.peerFingerprint256)) {
      throw new Error("Hue bridge certificate did not provide a fingerprint.");
    }
    const candidate = hueBridgeCandidateSchema.parse({
      id,
      name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : "Philips Hue Bridge",
      address: normalizedAddress,
      port: 443
    });
    return {
      candidate,
      peer: {
        bridgeId: candidate.id,
        address: candidate.address,
        port: candidate.port,
        certificateFingerprint256: inspection.peerFingerprint256
      }
    };
  }

  private async loadBroker(signal: AbortSignal): Promise<HueBridgeCandidate[]> {
    const response = await this.fetch(HUE_DISCOVERY_BROKER, { signal });
    if (!response.ok) throw new Error(`Hue discovery broker failed with HTTP ${response.status}.`);
    const body: unknown = await response.json();
    if (!Array.isArray(body)) throw new Error("Hue discovery broker returned an invalid response.");
    const candidates: HueBridgeCandidate[] = [];
    for (const record of body) {
      if (!isRecord(record)) continue;
      const id = normalizeBridgeId(record.id);
      const port = record.port;
      if (!id || typeof record.internalipaddress !== "string" || !Number.isInteger(port)) continue;
      const parsed = hueBridgeCandidateSchema.safeParse({
        id,
        name: "Philips Hue Bridge",
        address: record.internalipaddress,
        port
      });
      if (parsed.success) candidates.push(parsed.data);
    }
    return candidates;
  }
}

function deduplicateCandidates(candidates: readonly HueBridgeCandidate[]): HueBridgeCandidate[] {
  const byBridgeId = new Map<string, HueBridgeCandidate>();
  for (const candidate of candidates) {
    if (!byBridgeId.has(candidate.id)) byBridgeId.set(candidate.id, candidate);
  }
  return [...byBridgeId.values()];
}

const inspectManualBridgeWithHttps: HueManualBridgeInspector = (input) => new Promise((resolve, reject) => {
  const host = input.address.includes(":") && !input.address.startsWith("[") ? `[${input.address}]` : input.address;
  const request = nodeHttpsRequest(`https://${host}:${input.port}${input.path}`, {
    method: "GET",
    headers: { accept: "application/json" },
    signal: input.signal,
    agent: false,
    rejectUnauthorized: false
  }, (response) => {
    if ((response.statusCode ?? 0) < 200 || (response.statusCode ?? 0) >= 300) {
      response.resume();
      reject(new Error(`Hue bridge configuration request failed with HTTP ${response.statusCode ?? 0}.`));
      return;
    }
    const chunks: Buffer[] = [];
    let length = 0;
    response.on("data", (chunk: Buffer | Uint8Array) => {
      length += chunk.byteLength;
      if (length > MAX_CONFIG_BODY_BYTES) {
        request.destroy(new Error("Hue bridge configuration response exceeded the body-size cap."));
        return;
      }
      chunks.push(Buffer.from(chunk));
    });
    response.once("end", () => {
      try {
        const certificate = (response.socket as TLSSocket).getPeerCertificate();
        const certificateCommonName = certificate.subject?.CN;
        resolve({
          config: JSON.parse(Buffer.concat(chunks, length).toString("utf8")),
          certificateBridgeId: typeof certificateCommonName === "string" ? certificateCommonName : "",
          peerFingerprint256: certificate.fingerprint256 ?? ""
        });
      } catch {
        reject(new Error("Hue bridge configuration is invalid."));
      }
    });
  });
  request.once("error", reject);
  request.end();
});

function createMdnsQuery(windowMs: number): HueMdnsQuery {
  return (service, signal) => new Promise<readonly Buffer[]>((resolve, reject) => {
    throwIfAborted(signal);
    const socket = createSocket({ type: "udp4", reuseAddr: true });
    const packets: Buffer[] = [];
    let settled = false;
    const timer = setTimeout(() => finish(), Math.max(1, windowMs));

    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      try { socket.close(); } catch { /* already closed */ }
    };
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(packets);
    };
    const onAbort = () => finish(abortError());

    signal.addEventListener("abort", onAbort, { once: true });
    socket.on("message", (message) => packets.push(Buffer.from(message)));
    socket.once("error", finish);
    socket.bind(0, () => {
      if (settled) return;
      try {
        socket.setMulticastTTL(255);
        socket.send(buildDnsPtrQuery(service), HUE_MDNS_PORT, HUE_MDNS_ADDRESS, (error) => {
          if (error) finish(error);
        });
      } catch (error) {
        finish(error);
      }
    });
  });
}

function parseHueMdns(packets: readonly Buffer[]): HueBridgeCandidate[] {
  const records = packets.flatMap(parseDnsRecords);
  const instances = new Set(records
    .filter((record) => record.type === 12 && canonicalName(record.name) === HUE_MDNS_SERVICE)
    .map((record) => record.target)
    .filter((target): target is string => target !== undefined));
  const candidates: HueBridgeCandidate[] = [];

  for (const instance of instances) {
    const instanceKey = canonicalName(instance);
    const srv = records.find((record) => record.type === 33 && canonicalName(record.name) === instanceKey);
    const txt = records.find((record) => record.type === 16 && canonicalName(record.name) === instanceKey);
    if (!srv?.target || srv.port === undefined || !txt?.text) continue;
    const id = normalizeBridgeId(txt.text.bridgeid ?? txt.text.id);
    const address = records.find((record) =>
      (record.type === 1 || record.type === 28) && canonicalName(record.name) === canonicalName(srv.target!)
    )?.address;
    if (!id || !address) continue;
    const suffix = `.${HUE_MDNS_SERVICE}`;
    const displayName = instanceKey.endsWith(suffix) ? instance.slice(0, -suffix.length) : instance;
    const parsed = hueBridgeCandidateSchema.safeParse({ id, name: displayName || "Philips Hue Bridge", address, port: srv.port });
    if (parsed.success) candidates.push(parsed.data);
  }
  return candidates;
}

interface DnsRecord {
  readonly name: string;
  readonly type: number;
  readonly target?: string;
  readonly port?: number;
  readonly text?: Readonly<Record<string, string>>;
  readonly address?: string;
}

function parseDnsRecords(packet: Buffer): DnsRecord[] {
  try {
    if (packet.length < 12) return [];
    let offset = 12;
    const questionCount = packet.readUInt16BE(4);
    const recordCount = packet.readUInt16BE(6) + packet.readUInt16BE(8) + packet.readUInt16BE(10);
    for (let index = 0; index < questionCount; index += 1) {
      offset = readDnsName(packet, offset).nextOffset + 4;
      if (offset > packet.length) return [];
    }
    const records: DnsRecord[] = [];
    for (let index = 0; index < recordCount; index += 1) {
      const owner = readDnsName(packet, offset);
      offset = owner.nextOffset;
      if (offset + 10 > packet.length) return records;
      const type = packet.readUInt16BE(offset);
      const length = packet.readUInt16BE(offset + 8);
      const dataOffset = offset + 10;
      const end = dataOffset + length;
      if (end > packet.length) return records;
      const base: DnsRecord = { name: owner.name, type };
      if (type === 12) records.push({ ...base, target: readDnsName(packet, dataOffset).name });
      else if (type === 33 && length >= 6) records.push({ ...base, port: packet.readUInt16BE(dataOffset + 4), target: readDnsName(packet, dataOffset + 6).name });
      else if (type === 16) records.push({ ...base, text: parseTxt(packet.subarray(dataOffset, end)) });
      else if (type === 1 && length === 4) records.push({ ...base, address: [...packet.subarray(dataOffset, end)].join(".") });
      else if (type === 28 && length === 16) records.push({ ...base, address: ipv6Address(packet.subarray(dataOffset, end)) });
      offset = end;
    }
    return records;
  } catch {
    return [];
  }
}

function readDnsName(packet: Buffer, start: number): { name: string; nextOffset: number } {
  const labels: string[] = [];
  let offset = start;
  let nextOffset = start;
  let jumped = false;
  const visited = new Set<number>();
  while (offset < packet.length) {
    if (visited.has(offset)) throw new Error("DNS compression loop");
    visited.add(offset);
    const length = packet[offset]!;
    if ((length & 0xc0) === 0xc0) {
      if (offset + 1 >= packet.length) throw new Error("Truncated DNS pointer");
      const pointer = ((length & 0x3f) << 8) | packet[offset + 1]!;
      if (!jumped) nextOffset = offset + 2;
      jumped = true;
      offset = pointer;
      continue;
    }
    if (length === 0) {
      if (!jumped) nextOffset = offset + 1;
      return { name: `${labels.join(".")}.`, nextOffset };
    }
    if ((length & 0xc0) !== 0 || offset + 1 + length > packet.length) throw new Error("Invalid DNS label");
    labels.push(packet.toString("utf8", offset + 1, offset + 1 + length));
    offset += 1 + length;
    if (!jumped) nextOffset = offset;
  }
  throw new Error("Unterminated DNS name");
}

function parseTxt(data: Buffer): Readonly<Record<string, string>> {
  const result: Record<string, string> = {};
  let offset = 0;
  while (offset < data.length) {
    const length = data[offset]!;
    offset += 1;
    if (offset + length > data.length) break;
    const entry = data.toString("utf8", offset, offset + length);
    const equals = entry.indexOf("=");
    if (equals > 0) result[entry.slice(0, equals).toLowerCase()] = entry.slice(equals + 1);
    offset += length;
  }
  return result;
}

function buildDnsPtrQuery(service: string): Buffer {
  return Buffer.concat([
    Buffer.alloc(2),
    Buffer.from([0, 0, 0, 1, 0, 0, 0, 0, 0, 0]),
    encodeDnsName(service),
    Buffer.from([0, 12, 0, 1])
  ]);
}

function encodeDnsName(value: string): Buffer {
  const labels = value.replace(/\.$/, "").split(".");
  return Buffer.concat([...labels.map((label) => Buffer.concat([Buffer.from([Buffer.byteLength(label)]), Buffer.from(label)])), Buffer.from([0])]);
}

function ipv6Address(data: Buffer): string {
  const groups: string[] = [];
  for (let offset = 0; offset < data.length; offset += 2) groups.push(data.readUInt16BE(offset).toString(16));
  return groups.join(":");
}

function normalizeBridgeId(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase().replace(/[^0-9a-z]/g, "");
}

function normalizeFingerprint(value: string): string {
  return value.trim().toLowerCase().replace(/[^0-9a-f]/g, "");
}

function canonicalName(value: string): string {
  return value.toLowerCase().replace(/\.*$/, ".");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortError();
}

function abortError(): DOMException {
  return new DOMException("The operation was aborted.", "AbortError");
}

function withAbort<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    operation.then(
      (value) => { signal.removeEventListener("abort", onAbort); resolve(value); },
      (error) => { signal.removeEventListener("abort", onAbort); reject(error); }
    );
  });
}

function withTimeout<T>(operation: (signal: AbortSignal) => Promise<T>, parentSignal: AbortSignal, timeoutMs: number): Promise<T> {
  throwIfAborted(parentSignal);
  const controller = new AbortController();
  const onParentAbort = () => controller.abort(parentSignal.reason);
  parentSignal.addEventListener("abort", onParentAbort, { once: true });
  const timedOperation = new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error("Hue discovery broker timed out."));
    }, Math.max(1, timeoutMs));
    operation(controller.signal).then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); }
    );
  });
  return withAbort(timedOperation, parentSignal)
    .finally(() => parentSignal.removeEventListener("abort", onParentAbort));
}

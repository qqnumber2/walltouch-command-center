import { describe, expect, it, vi } from "vitest";
import {
  LocalHueDiscovery,
  type HueDiscoveryFetch,
  type HueManualBridgeInspector,
  type HueMdnsQuery
} from "./hueDiscovery";

const MDNS_BRIDGE_ID = "001788fffe123456";

describe("LocalHueDiscovery", () => {
  it("decodes a _hue._tcp.local. mDNS response into a strict bridge candidate", async () => {
    const queryMdns: HueMdnsQuery = vi.fn(async (service) => {
      expect(service).toBe("_hue._tcp.local.");
      return [hueMdnsFixture({ bridgeId: "00:17:88:FF:FE:12:34:56", address: "192.168.1.23", port: 443 })];
    });
    const discovery = new LocalHueDiscovery({ queryMdns, fetch: brokerFetch([]) });

    await expect(discovery.discover(new AbortController().signal)).resolves.toEqual([{
      id: MDNS_BRIDGE_ID,
      name: "Living Room Bridge",
      address: "192.168.1.23",
      port: 443
    }]);
  });

  it("accepts official discovery broker records", async () => {
    const fetch = brokerFetch([{ id: "001788FFFEABCDEF", internalipaddress: "10.0.0.8", port: 8443 }]);
    const discovery = new LocalHueDiscovery({ queryMdns: emptyMdns, fetch });

    await expect(discovery.discover(new AbortController().signal)).resolves.toEqual([{
      id: "001788fffeabcdef",
      name: "Philips Hue Bridge",
      address: "10.0.0.8",
      port: 8443
    }]);
    expect(fetch).toHaveBeenCalledWith("https://discovery.meethue.com/", expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it("deduplicates normalized bridge IDs and prefers the local mDNS endpoint", async () => {
    const queryMdns: HueMdnsQuery = async () => [
      hueMdnsFixture({ bridgeId: "00:17:88:FF:FE:12:34:56", address: "192.168.1.23", port: 443 })
    ];
    const discovery = new LocalHueDiscovery({
      queryMdns,
      fetch: brokerFetch([{ id: "00-17-88-ff-fe-12-34-56", internalipaddress: "10.10.10.10", port: 443 }])
    });

    await expect(discovery.discover(new AbortController().signal)).resolves.toEqual([expect.objectContaining({
      id: MDNS_BRIDGE_ID,
      address: "192.168.1.23"
    })]);
  });

  it("returns mDNS bridges when the broker fails", async () => {
    const queryMdns: HueMdnsQuery = async () => [
      hueMdnsFixture({ bridgeId: "001788fffe123456", address: "192.168.1.23", port: 443 })
    ];
    const fetch: HueDiscoveryFetch = vi.fn(async () => { throw new Error("broker offline"); });
    const discovery = new LocalHueDiscovery({ queryMdns, fetch });

    await expect(discovery.discover(new AbortController().signal)).resolves.toEqual([
      expect.objectContaining({ id: MDNS_BRIDGE_ID, address: "192.168.1.23" })
    ]);
  });

  it("returns local mDNS bridges without starting a stalled broker fallback", async () => {
    const queryMdns: HueMdnsQuery = async () => [
      hueMdnsFixture({ bridgeId: "001788fffe123456", address: "192.168.1.23", port: 443 })
    ];
    const fetch: HueDiscoveryFetch = vi.fn(() => new Promise<Response>(() => undefined));
    const discovery = new LocalHueDiscovery({ queryMdns, fetch });

    await expect(discovery.discover(new AbortController().signal)).resolves.toEqual([
      expect.objectContaining({ id: MDNS_BRIDGE_ID, address: "192.168.1.23" })
    ]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("bounds the broker fallback independently after local discovery is empty", async () => {
    vi.useFakeTimers();
    try {
      let brokerSignal: AbortSignal | undefined;
      const fetch: HueDiscoveryFetch = vi.fn((_input, init) => {
        brokerSignal = init?.signal;
        return new Promise<Response>(() => undefined);
      });
      const discovery = new LocalHueDiscovery({ queryMdns: emptyMdns, fetch, brokerTimeoutMs: 25 });

      const pending = discovery.discover(new AbortController().signal);
      const result = expect(pending).resolves.toEqual([]);
      await vi.advanceTimersByTimeAsync(25);

      await result;
      expect(brokerSignal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels a stalled broker fallback immediately when the caller aborts", async () => {
    vi.useFakeTimers();
    let pending: Promise<readonly unknown[]> | undefined;
    try {
      let brokerSignal: AbortSignal | undefined;
      let markStarted: (() => void) | undefined;
      const started = new Promise<void>((resolve) => { markStarted = resolve; });
      const fetch: HueDiscoveryFetch = vi.fn((_input, init) => {
        brokerSignal = init?.signal;
        markStarted?.();
        return new Promise<Response>(() => undefined);
      });
      const controller = new AbortController();
      const discovery = new LocalHueDiscovery({ queryMdns: emptyMdns, fetch, brokerTimeoutMs: 10_000 });

      pending = discovery.discover(controller.signal);
      let outcome: unknown;
      void pending.then((value) => { outcome = value; }, (error: unknown) => { outcome = error; });
      await started;
      controller.abort();
      await vi.advanceTimersByTimeAsync(0);

      expect(outcome).toMatchObject({ name: "AbortError" });
      expect(brokerSignal?.aborted).toBe(true);
    } finally {
      await vi.runAllTimersAsync();
      await pending?.catch(() => undefined);
      vi.useRealTimers();
    }
  });

  it("honors cancellation without beginning discovery I/O", async () => {
    const controller = new AbortController();
    controller.abort();
    const queryMdns = vi.fn<HueMdnsQuery>(emptyMdns);
    const fetch = brokerFetch([]);
    const discovery = new LocalHueDiscovery({ queryMdns, fetch });

    await expect(discovery.discover(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(queryMdns).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("validates /api/config through bridge-aware HTTPS and binds its fingerprint to the matching bridge ID", async () => {
    const fetch = brokerFetch([]);
    const inspectManualBridge: HueManualBridgeInspector = vi.fn(async () => ({
      config: { name: "Kitchen Bridge", bridgeid: "00:17:88:FF:FE:AB:CD:EF" },
      certificateBridgeId: "001788FFFEABCDEF",
      peerFingerprint256: "AA:BB:CC"
    }));
    const discovery = new LocalHueDiscovery({ queryMdns: emptyMdns, fetch, inspectManualBridge });

    await expect(discovery.validateManualAddress("192.168.1.90", new AbortController().signal)).resolves.toEqual({
      candidate: {
        id: "001788fffeabcdef",
        name: "Kitchen Bridge",
        address: "192.168.1.90",
        port: 443
      },
      peer: {
        bridgeId: "001788fffeabcdef",
        address: "192.168.1.90",
        port: 443,
        certificateFingerprint256: "AA:BB:CC"
      }
    });
    expect(inspectManualBridge).toHaveBeenCalledWith({
      address: "192.168.1.90",
      port: 443,
      path: "/api/config",
      signal: expect.any(AbortSignal)
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects a manual endpoint whose certificate bridge ID differs from /api/config", async () => {
    const inspectManualBridge: HueManualBridgeInspector = async () => ({
      config: { name: "Kitchen Bridge", bridgeid: "001788FFFEABCDEF" },
      certificateBridgeId: "001788FFFE000000",
      peerFingerprint256: "AA:BB:CC"
    });
    const discovery = new LocalHueDiscovery({ queryMdns: emptyMdns, fetch: brokerFetch([]), inspectManualBridge });

    await expect(discovery.validateManualAddress("192.168.1.90", new AbortController().signal))
      .rejects.toThrow("certificate identity did not match");
  });
});

const emptyMdns: HueMdnsQuery = async () => [];

function brokerFetch(records: unknown[]): HueDiscoveryFetch {
  return vi.fn(async () => new Response(JSON.stringify(records), {
    status: 200,
    headers: { "content-type": "application/json" }
  }));
}

function hueMdnsFixture(input: { bridgeId: string; address: string; port: number }): Buffer {
  const service = dnsName("_hue._tcp.local.");
  const instance = dnsName("Living Room Bridge._hue._tcp.local.");
  const host = dnsName("Philips-hue.local.");
  const ptr = record(service, 12, instance);
  const srvData = Buffer.concat([uint16(0), uint16(0), uint16(input.port), host]);
  const srv = record(instance, 33, srvData);
  const text = Buffer.from(`bridgeid=${input.bridgeId}`, "utf8");
  const txt = record(instance, 16, Buffer.concat([Buffer.from([text.length]), text]));
  const address = record(host, 1, Buffer.from(input.address.split(".").map(Number)));
  return Buffer.concat([
    Buffer.from([0x12, 0x34, 0x84, 0x00]),
    uint16(0),
    uint16(1),
    uint16(3),
    uint16(0),
    ptr,
    srv,
    txt,
    address
  ]);
}

function record(name: Buffer, type: number, data: Buffer): Buffer {
  return Buffer.concat([name, uint16(type), uint16(1), Buffer.from([0, 0, 0, 120]), uint16(data.length), data]);
}

function dnsName(value: string): Buffer {
  const labels = value.replace(/\.$/, "").split(".");
  return Buffer.concat([...labels.map((label) => Buffer.concat([Buffer.from([Buffer.byteLength(label)]), Buffer.from(label)])), Buffer.from([0])]);
}

function uint16(value: number): Buffer {
  const result = Buffer.alloc(2);
  result.writeUInt16BE(value);
  return result;
}

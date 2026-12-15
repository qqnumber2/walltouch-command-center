import { AudioRouter, routeAudioEvent } from "./audioRouter";

describe("audio router", () => {
  it("routes only a strict semantic event from the current shell or dock sender", () => {
    const send = vi.fn();
    const dependencies = {
      trustedSenderIds: () => [11, 22],
      enabled: () => true,
      safeMode: () => false,
      hostReady: () => true,
      send
    };
    expect(routeAudioEvent(11, { event: "commit" }, dependencies)).toBe(true);
    expect(send).toHaveBeenCalledWith({ type: "play", event: "commit" });
    expect(() => routeAudioEvent(99, { event: "commit" }, dependencies)).toThrow("sender");
    expect(() => routeAudioEvent(11, { event: "contact" }, dependencies)).toThrow();
    expect(() => routeAudioEvent(11, { event: "commit", provider: "private" }, dependencies)).toThrow();
  });

  it("drops without queue while Off, unselected, safe, or host-not-ready", () => {
    const send = vi.fn();
    let enabled = false;
    let safe = false;
    let ready = false;
    const dependencies = {
      trustedSenderIds: () => [11],
      enabled: () => enabled,
      safeMode: () => safe,
      hostReady: () => ready,
      send
    };
    expect(routeAudioEvent(11, { event: "commit" }, dependencies)).toBe(false);
    enabled = true;
    expect(routeAudioEvent(11, { event: "commit" }, dependencies)).toBe(false);
    ready = true;
    safe = true;
    expect(routeAudioEvent(11, { event: "commit" }, dependencies)).toBe(false);
    safe = false;
    expect(routeAudioEvent(11, { event: "swipe" }, dependencies)).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ type: "play", event: "swipe" });
  });

  it("requires a current host sender to become ready and clears readiness on crash", () => {
    const send = vi.fn();
    let hostId = 33;
    const router = new AudioRouter({
      trustedSenderIds: () => [11, 22],
      hostSenderId: () => hostId,
      enabled: () => true,
      safeMode: () => false,
      send
    });
    expect(() => router.status(99, { status: "ready" })).toThrow("host sender");
    router.status(33, { status: "ready" });
    expect(router.route(11, { event: "failure" })).toBe(true);
    router.hostGone();
    expect(router.route(11, { event: "failure" })).toBe(false);
    hostId = 44;
    router.status(44, { status: "ready" });
    expect(router.route(22, { event: "commit" })).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("sends lifecycle clears only to a ready host", () => {
    const send = vi.fn();
    const router = new AudioRouter({
      trustedSenderIds: () => [11],
      hostSenderId: () => 33,
      enabled: () => true,
      safeMode: () => false,
      send
    });
    expect(router.clear("lock")).toBe(false);
    router.status(33, { status: "ready" });
    expect(router.clear("shield")).toBe(true);
    expect(send).toHaveBeenCalledWith({ type: "clear", reason: "shield" });
  });
});

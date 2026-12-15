import { describe, expect, it, vi } from "vitest";
import { NewsLaunchError, openNewsItem } from "./newsLaunch";

const item = {
  id: "a".repeat(20),
  title: "Source headline",
  source: "Source",
  publishedAt: null,
  url: "https://news.example.test/story",
  summary: "Summary"
};

type TestPorts = Parameters<typeof openNewsItem>[1] & { getProvisioningReady(): Promise<boolean> };

function dependencies(overrides: Partial<TestPorts> = {}) {
  return {
    getNews: vi.fn(async () => ({ items: [item], updatedAt: "2026-08-30T12:00:00.000Z", stale: false })),
    getProvisioningReady: vi.fn(async () => true),
    isSafeMode: () => false,
    hasRecentGesture: vi.fn(() => true),
    openExternal: vi.fn(async () => undefined),
    ...overrides
  };
}

describe("main-owned news launches", () => {
  it("rejects a renderer payload that is not a closed news item identifier", async () => {
    const ports = dependencies();

    await expect(openNewsItem("https://attacker.example/", ports)).rejects.toMatchObject({
      code: "NEWS_ITEM_INVALID"
    } satisfies Partial<NewsLaunchError>);
    expect(ports.getNews).not.toHaveBeenCalled();
    expect(ports.openExternal).not.toHaveBeenCalled();
  });

  it("rejects an unknown item instead of accepting a renderer-supplied URL", async () => {
    const ports = dependencies();

    await expect(openNewsItem("b".repeat(20), ports)).rejects.toMatchObject({ code: "NEWS_ITEM_UNKNOWN" } satisfies Partial<NewsLaunchError>);
    expect(ports.openExternal).not.toHaveBeenCalled();
  });

  it("blocks external news during Safe Home recovery before resolving an item", async () => {
    const ports = dependencies({ isSafeMode: () => true });

    await expect(openNewsItem(item.id, ports)).rejects.toMatchObject({ code: "EXTERNAL_LAUNCH_BLOCKED" } satisfies Partial<NewsLaunchError>);
    expect(ports.getNews).not.toHaveBeenCalled();
    expect(ports.openExternal).not.toHaveBeenCalled();
  });

  it("opens a validated public story without owner authentication", async () => {
    const ports = dependencies();

    await openNewsItem(item.id, ports);

    expect(ports.openExternal).toHaveBeenCalledWith("https://news.example.test/story");
  });

  it("opens an explicitly selected story even when unrelated setup is incomplete", async () => {
    const ports = dependencies({ getProvisioningReady: async () => false });

    await openNewsItem(item.id, ports);
    expect(ports.openExternal).toHaveBeenCalledExactlyOnceWith("https://news.example.test/story");
  });

  it("requires fresh activation before resolving the cached item", async () => {
    const ports = dependencies({ hasRecentGesture: vi.fn(() => false) });

    await expect(openNewsItem(item.id, ports)).rejects.toMatchObject({ code: "EXTERNAL_LAUNCH_BLOCKED" } satisfies Partial<NewsLaunchError>);
    expect(ports.getNews).not.toHaveBeenCalled();
    expect(ports.openExternal).not.toHaveBeenCalled();
  });

  it("rechecks activation and recovery after resolving the cached target", async () => {
    const order: string[] = [];
    const ports = dependencies({
      getProvisioningReady: vi.fn(async () => { order.push("provisioning"); return true; }),
      isSafeMode: vi.fn(() => { order.push("safe-home"); return false; }),
      hasRecentGesture: vi.fn(() => { order.push("activation"); return true; }),
      getNews: vi.fn(async () => { order.push("target"); return { items: [item], updatedAt: null, stale: false }; }),
      openExternal: vi.fn(async () => { order.push("launch"); })
    });

    await openNewsItem(item.id, ports);

    expect(order).toEqual(["safe-home", "activation", "target", "safe-home", "activation", "launch"]);
  });

  it.each(["gesture expired", "recovery started"])("does not launch after lookup if %s", async (change) => {
    let allowed = true;
    const ports = dependencies({
      hasRecentGesture: () => change !== "gesture expired" || allowed,
      isSafeMode: () => change === "recovery started" && !allowed,
      getNews: async () => {
        await Promise.resolve();
        allowed = false;
        return { items: [item], updatedAt: null, stale: false };
      }
    });
    await expect(openNewsItem(item.id, ports)).rejects.toMatchObject({ code: "EXTERNAL_LAUNCH_BLOCKED" });
    expect(ports.openExternal).not.toHaveBeenCalled();
  });

  it("resolves the current main-owned item and opens only its revalidated HTTPS URL", async () => {
    const ports = dependencies();

    await openNewsItem(item.id, ports);

    expect(ports.openExternal).toHaveBeenCalledWith("https://news.example.test/story");
  });

  it("rejects a non-HTTPS URL even when it appears in the current news snapshot", async () => {
    const ports = dependencies({
      getNews: vi.fn(async () => ({
        items: [{ ...item, url: "http://news.example.test/story" }],
        updatedAt: "2026-08-30T12:00:00.000Z",
        stale: false
      }))
    });

    await expect(openNewsItem(item.id, ports)).rejects.toMatchObject({ code: "NEWS_ITEM_INVALID" } satisfies Partial<NewsLaunchError>);
    expect(ports.openExternal).not.toHaveBeenCalled();
  });
});

// @vitest-environment node
import { expect, it, vi } from "vitest";
import { tvKeySchema } from "../shared/tvRemote";
import { registerTvRemoteIpc, openMirrorPicker, matchesTvIdentity } from "./tvRemote";

it("rejects arbitrary keys and verifies the discovered TV identity", () => {
  expect(tvKeySchema.safeParse("KEY_VOLUP").success).toBe(true);
  expect(tvKeySchema.safeParse("http://example.com").success).toBe(false);
  expect(matchesTvIdentity({ device: { wifiMac: "44:5c:e9:e0:08:6e", modelName: "QN85Q90TAFXZA" } })).toBe(true);
  expect(matchesTvIdentity({ device: { wifiMac: "00:00:00:00:00:00", modelName: "QN85Q90TAFXZA" } })).toBe(false);
});
it("opens only the fixed Windows Cast URI and propagates errors", async () => {
  const open = vi.fn().mockResolvedValue(undefined);
  await openMirrorPicker(open, "win32");
  expect(open).toHaveBeenCalledExactlyOnceWith("ms-settings-connectabledevices:devicediscovery");
  await expect(openMirrorPicker(open, "linux")).rejects.toThrow(/Windows/);
  await expect(openMirrorPicker(vi.fn().mockRejectedValue(new Error("failed")), "win32")).rejects.toThrow("failed");
});
it("allows only the trusted shell and fixed, validated envelopes", async () => {
  const handlers = new Map<string, (event: { sender: { id: number } }, ...args: unknown[]) => unknown>();
  const mirrorDisplay = vi.fn();
  const sendTvKey = vi.fn();
  registerTvRemoteIpc({ handle: (name, handler) => { handlers.set(name, handler); } }, () => 11,
    { getTvStatus: vi.fn(), connectTvRemote: vi.fn(), sendTvKey, mirrorDisplay });
  const mirror = handlers.get("tv:mirror")!;
  expect(() => mirror({ sender: { id: 22 } }, {})).toThrow(/Untrusted/);
  expect(() => mirror({ sender: { id: 11 } }, { url: "evil" })).toThrow();
  expect(() => mirror({ sender: { id: 11 } }, {}, {})).toThrow();
  await mirror({ sender: { id: 11 } }, {});
  expect(mirrorDisplay).toHaveBeenCalledOnce();
  expect(() => handlers.get("tv:key")!({ sender: { id: 11 } }, { key: "KEY_FACTORY" })).toThrow();
  await handlers.get("tv:key")!({ sender: { id: 11 } }, { key: "KEY_VOLUP" });
  expect(sendTvKey).toHaveBeenCalledWith("KEY_VOLUP");
});

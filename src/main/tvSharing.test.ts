// @vitest-environment node
import { expect, it, vi } from "vitest";
import { TvSharingController, selectSamsungDisplay, matchVerifiedTvBounds, type TvSharingPorts } from "./tvSharing";

const wall = { id: 1, label: "PX275h", bounds: { x: 0, y: 0, width: 1440, height: 2560 } };
const tv = { id: 2, label: "[TV] Samsung Q90 Series (85)", bounds: { x: 1440, y: 0, width: 1920, height: 1080 } };
const source = { id: "screen:0:0", name: "Wall screen", displayId: "1" };
it("maps a native-verified Samsung target by exact unique geometry, never its generic EDID label", () => {
  const generic = { ...tv, label: "SAMSUNG" };
  expect(matchVerifiedTvBounds([wall, generic], 1, tv.bounds)).toEqual(generic);
  expect(matchVerifiedTvBounds([wall, generic], 1, wall.bounds)).toBeUndefined();
  expect(matchVerifiedTvBounds([wall, generic, { ...generic, id: 3 }], 1, tv.bounds)).toBeUndefined();
  expect(matchVerifiedTvBounds([wall, generic], 1, { ...tv.bounds, width: 1280 })).toBeUndefined();
  const overlapping = { ...generic, bounds: { ...tv.bounds, x: 0 } };
  expect(matchVerifiedTvBounds([wall, overlapping], 1, overlapping.bounds)).toBeUndefined();
});
function setup() {
  let displays = [wall, tv];
  const output = { close: vi.fn() };
  const deps = { displays: () => displays, primaryId: () => 1,
    sources: vi.fn(async () => [source, { id: "window:55:0", name: "Video browser", displayId: "" }, { id: "screen:1:0", name: "TV", displayId: "2" }]),
    connect: vi.fn<TvSharingPorts["connect"]>(async () => { displays = [wall, tv]; }),
    open: vi.fn<TvSharingPorts["open"]>(async () => output) };
  const service = new TvSharingController(deps);
  return { service, deps, output, setDisplays: (value: typeof displays) => { displays = value; } };
}
it("selects only a named Samsung secondary display, never the wall or a random monitor", () => {
  expect(selectSamsungDisplay([wall, tv], 1)).toEqual(tv);
  expect(selectSamsungDisplay([wall, { ...tv, label: "Dell" }], 1)).toBeUndefined();
  expect(selectSamsungDisplay([wall, { ...tv, label: "Samsung Q90 Series (65)" }], 1)).toBeUndefined();
  expect(selectSamsungDisplay([wall, tv], 2)).toBeUndefined();
});
it("offers the wall and app windows, excluding the TV capture", async () => {
  const { service } = setup();
  expect(await service.listSources()).toEqual([
    { id: "screen:0:0", name: "Wall screen", kind: "screen" }, { id: "window:55:0", name: "Video browser", kind: "window" }
  ]);
});
it("shares an offered landscape window on the TV without changing primary geometry", async () => {
  const { service, deps } = setup();
  await service.listSources();
  await expect(service.start({ sourceId: "window:55:0", fit: "contain" })).resolves.toMatchObject({ state: "sharing", sourceName: "Video browser" });
  expect(deps.open).toHaveBeenCalledWith(expect.objectContaining({ id: "window:55:0" }), tv, "contain", expect.any(Function), expect.any(AbortSignal));
  expect(deps.connect).not.toHaveBeenCalled();
  expect(wall.bounds).toEqual({ x: 0, y: 0, width: 1440, height: 2560 });
});
it("rejects unoffered or vanished capture targets", async () => {
  const { service, deps } = setup();
  await expect(service.start({ sourceId: "window:evil", fit: "cover" })).rejects.toThrow(/Choose/);
  await service.listSources();
  deps.sources.mockResolvedValue([]);
  await expect(service.start({ sourceId: source.id, fit: "contain" })).rejects.toThrow(/no longer/);
  expect(deps.open).not.toHaveBeenCalled();
});
it("connects the Samsung automatically when absent", async () => {
  const { service, deps, setDisplays } = setup();
  setDisplays([wall]);
  await service.listSources();
  await service.start({ sourceId: source.id, fit: "contain" });
  expect(deps.connect).toHaveBeenCalledOnce();
});
it("rejects a reused window handle after the source list was offered", async () => {
  const { service, deps } = setup();
  await service.listSources();
  deps.sources.mockResolvedValue([{ id: "window:55:0", name: "Unrelated private window", displayId: "" }]);
  await expect(service.start({ sourceId: "window:55:0", fit: "contain" })).rejects.toThrow(/no longer/);
  expect(deps.open).not.toHaveBeenCalled();
});
it("stops output when the TV disappears", async () => {
  const { service, output, setDisplays } = setup();
  await service.listSources();
  await service.start({ sourceId: source.id, fit: "contain" });
  setDisplays([wall]);
  service.displaysChanged();
  expect(output.close).toHaveBeenCalledOnce();
  expect(service.status().state).toBe("idle");
});
it("closes a late output after Stop cancels a pending start", async () => {
  const { service, deps, output } = setup();
  let finish!: (value: typeof output) => void;
  deps.open.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await service.listSources();
  const pending = service.start({ sourceId: source.id, fit: "contain" });
  await vi.waitFor(() => expect(deps.open).toHaveBeenCalledOnce());
  service.stop(); finish(output);
  await pending;
  expect(output.close).toHaveBeenCalledOnce();
  expect(service.status().state).toBe("idle");
});
it("does not start duplicate captures on repeated taps", async () => {
  const { service, deps } = setup();
  await service.listSources();
  await service.start({ sourceId: source.id, fit: "contain" });
  await service.start({ sourceId: source.id, fit: "contain" });
  expect(deps.open).toHaveBeenCalledOnce();
});
it("reports capture failure instead of claiming sharing", async () => {
  const { service, deps } = setup();
  deps.open.mockRejectedValue(new Error("Capture unavailable"));
  await service.listSources();
  await expect(service.start({ sourceId: source.id, fit: "contain" })).rejects.toThrow("Capture unavailable");
  expect(service.status()).toMatchObject({ state: "error", message: "Capture unavailable" });
});
it("aborts pending connection and lets a fresh Start proceed immediately", async () => {
  const { service, deps, setDisplays } = setup();
  setDisplays([wall]);
  deps.connect.mockImplementation(signal => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true })));
  await service.listSources();
  const first = service.start({ sourceId: source.id, fit: "contain" });
  service.stop();
  expect(deps.connect.mock.calls[0][0].aborted).toBe(true);
  setDisplays([wall, tv]);
  await expect(service.start({ sourceId: source.id, fit: "contain" })).resolves.toMatchObject({ state: "sharing" });
  await first;
});
it("aborts output startup and stops when TV geometry or identity changes", async () => {
  const { service, deps, output, setDisplays } = setup();
  await service.listSources();
  await service.start({ sourceId: source.id, fit: "contain" });
  setDisplays([wall, { ...tv, bounds: { ...tv.bounds, x: 0 } }]);
  service.displaysChanged();
  expect(output.close).toHaveBeenCalledOnce();
  expect(deps.open.mock.calls[0][4].aborted).toBe(true);
});

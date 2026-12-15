import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import type { ResourceManifestFile } from "./provisioning/resourceManifest";
import {
  createWindowsTrafficLabAssetReader,
  type TrafficLabAssetReaderProcess,
  type WindowsTrafficLabAssetReaderOptions
} from "./trafficLabAssetReader";

const body = Buffer.from("index");
const file: ResourceManifestFile = {
  path: "traffic-lab/app/index.html",
  bytes: body.byteLength,
  mediaType: "text/html; charset=utf-8",
  sha256: createHash("sha256").update(body).digest("hex")
};

function setup(onSpawn?: () => void) {
  const child = new EventEmitter() as EventEmitter & TrafficLabAssetReaderProcess;
  child.stdout = new EventEmitter();
  child.kill = vi.fn(() => true);
  let timeoutListener: (() => void) | undefined;
  const timers = {
    setTimeout: vi.fn((listener: () => void) => {
      timeoutListener = listener;
      return 41;
    }),
    clearTimeout: vi.fn()
  };
  const spawnProcess = vi.fn<WindowsTrafficLabAssetReaderOptions["spawnProcess"]>(() => {
    onSpawn?.();
    return child;
  });
  const reader = createWindowsTrafficLabAssetReader({ spawnProcess, timers });
  const emitResult = (result: unknown) => {
    (child.stdout as EventEmitter).emit("data", JSON.stringify(result));
    child.emit("close", 0);
  };
  return { child, reader, spawnProcess, timers, emitResult, fireTimeout: () => timeoutListener?.() };
}

describe("Windows Traffic Lab verified asset reader", () => {
  const secondFile = { ...file, path: "traffic-lab/app/assets/app.js" };
  const resultFor = (entry: ResourceManifestFile, bytes = body) => ({
    status: "ok", finalPath: `C:\\WallTouch\\resources\\${entry.path.replaceAll("/", "\\")}`,
    length: bytes.length, bytesBase64: bytes.toString("base64")
  });

  it("reads a complete ordered batch through one Windows helper", async () => {
    const fixture = setup();
    const reading = fixture.reader.readVerifiedAssets!("C:\\WallTouch\\resources", [file, secondFile]);
    fixture.emitResult([resultFor(file), resultFor(secondFile)]);
    await expect(reading).resolves.toEqual([body, body]);
    expect(fixture.spawnProcess).toHaveBeenCalledOnce();
    expect(JSON.parse(fixture.spawnProcess.mock.calls[0]![2].env.WALLTOUCH_TRAFFIC_ASSETS!)).toEqual([
      { path: "traffic-lab/app/index.html", bytes: 5 }, { path: "traffic-lab/app/assets/app.js", bytes: 5 }
    ]);
  });

  it.each(["missing", "swapped", "corrupt", "outside"])("rejects a %s batch without returning partial data", async (kind) => {
    const fixture = setup();
    const reading = fixture.reader.readVerifiedAssets!("C:\\WallTouch\\resources", [file, secondFile]);
    const entries = [resultFor(file), resultFor(secondFile)];
    if (kind === "missing") entries.pop();
    if (kind === "swapped") entries.reverse();
    if (kind === "corrupt") entries[1] = resultFor(secondFile, Buffer.from("other"));
    if (kind === "outside") entries[1]!.finalPath = "C:\\outside\\app.js";
    fixture.emitResult(entries);
    await expect(reading).rejects.toThrow(/TRAFFIC_LAB_ASSET_/);
  });

  it("rejects an over-budget batch before starting a helper", async () => {
    const fixture = setup();
    await expect(fixture.reader.readVerifiedAssets!("C:\\WallTouch\\resources", Array.from({ length: 65 }, () => file))).rejects.toThrow("TRAFFIC_LAB_ASSET_INVALID");
    expect(fixture.spawnProcess).not.toHaveBeenCalled();
  });

  it("returns stable bytes read through a handle whose final path is the exact verified asset path", async () => {
    const fixture = setup();

    const reading = fixture.reader.readVerifiedAsset("C:\\WallTouch\\resources", file);
    fixture.emitResult({
      status: "ok",
      finalPath: "\\\\?\\C:\\WallTouch\\resources\\traffic-lab\\app\\index.html",
      length: body.byteLength,
      bytesBase64: body.toString("base64")
    });

    await expect(reading).resolves.toEqual(body);
    const [executable, args, options] = fixture.spawnProcess.mock.calls[0]!;
    expect(executable).toBe("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    expect(args.join(" ")).not.toContain("WallTouch");
    expect(options.env).toMatchObject({
      WALLTOUCH_TRAFFIC_ROOT: "C:\\WallTouch\\resources",
      WALLTOUCH_TRAFFIC_RELATIVE_PATH: "traffic-lab/app/index.html",
      WALLTOUCH_TRAFFIC_EXPECTED_BYTES: "5"
    });
  });

  it("rejects an outside final handle path after an outside-inside-outside pathname schedule", async () => {
    const schedule = ["outside"];
    const fixture = setup(() => { schedule.push("inside"); });

    const reading = fixture.reader.readVerifiedAsset("C:\\WallTouch\\resources", file);
    schedule.push("outside");
    fixture.emitResult({
      status: "ok",
      finalPath: "\\\\?\\C:\\outside\\index.html",
      length: body.byteLength,
      bytesBase64: body.toString("base64")
    });

    await expect(reading).rejects.toThrow("TRAFFIC_LAB_ASSET_UNAVAILABLE");
    expect(schedule).toEqual(["outside", "inside", "outside"]);
  });

  it("rejects a stable outside final handle path", async () => {
    const fixture = setup();
    const reading = fixture.reader.readVerifiedAsset("C:\\WallTouch\\resources", file);
    fixture.emitResult({
      status: "ok",
      finalPath: "C:\\outside\\index.html",
      length: body.byteLength,
      bytesBase64: body.toString("base64")
    });
    await expect(reading).rejects.toThrow("TRAFFIC_LAB_ASSET_UNAVAILABLE");
  });

  it("rejects an opened handle larger than the manifest byte bound", async () => {
    const fixture = setup();
    const reading = fixture.reader.readVerifiedAsset("C:\\WallTouch\\resources", file);
    fixture.emitResult({
      status: "oversize",
      finalPath: "C:\\WallTouch\\resources\\traffic-lab\\app\\index.html",
      length: body.byteLength + 1,
      bytesBase64: ""
    });
    await expect(reading).rejects.toThrow("TRAFFIC_LAB_ASSET_INTEGRITY");
  });

  it("rejects same-length bytes whose digest differs from the manifest", async () => {
    const fixture = setup();
    const reading = fixture.reader.readVerifiedAsset("C:\\WallTouch\\resources", file);
    fixture.emitResult({
      status: "ok",
      finalPath: "C:\\WallTouch\\resources\\traffic-lab\\app\\index.html",
      length: body.byteLength,
      bytesBase64: Buffer.from("other").toString("base64")
    });
    await expect(reading).rejects.toThrow("TRAFFIC_LAB_ASSET_INTEGRITY");
  });

  it("kills a stalled reader at the bounded timeout", async () => {
    const fixture = setup();
    const reading = fixture.reader.readVerifiedAsset("C:\\WallTouch\\resources", file);
    fixture.fireTimeout();
    await expect(reading).rejects.toThrow("TRAFFIC_LAB_ASSET_TIMEOUT");
    expect(fixture.child.kill).toHaveBeenCalledTimes(1);
  });

  it("kills a reader whose output exceeds the manifest-derived bound", async () => {
    const fixture = setup();
    const reading = fixture.reader.readVerifiedAsset("C:\\WallTouch\\resources", file);
    (fixture.child.stdout as EventEmitter).emit("data", Buffer.alloc(5000));
    await expect(reading).rejects.toThrow("TRAFFIC_LAB_ASSET_INVALID");
    expect(fixture.child.kill).toHaveBeenCalledTimes(1);
  });
});

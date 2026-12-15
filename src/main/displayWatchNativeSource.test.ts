import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

describe("display watcher native source authority", () => {
  it("establishes session and console independently from their registered GUID callbacks", async () => {
    const source = await readFile(resolve("native/display-watch/WallTouch.DisplayWatch.cs"), "utf8");
    expect(source).toContain("RegisterPowerSettingNotification(windowHandle, ref sessionGuid");
    expect(source).toContain("RegisterPowerSettingNotification(windowHandle, ref consoleGuid");
    expect(source).toMatch(/setting\.PowerSetting == GUID_SESSION_DISPLAY_STATUS\s*\?\s*"session"\s*:\s*"console"/);
    expect(source).not.toContain("QueryCurrentDisplayState");
    expect(source).not.toContain("CallNtPowerInformation");
    expect(source).not.toContain("GetDevicePowerState");
    expect(source).not.toMatch(/EmitState\("session",\s*currentState\)[\s\S]*EmitState\("console",\s*currentState\)/);
  });

  it("keeps the audited source bytes LF-only and identical to the package manifest", async () => {
    const sourcePath = resolve("native/display-watch/WallTouch.DisplayWatch.cs");
    const source = await readFile(sourcePath);
    const manifest = JSON.parse(await readFile(resolve("resources/display-watch/manifest.json"), "utf8")) as { sourceSha256: string };
    const attributes = execFileSync("git", ["check-attr", "eol", "--", "native/display-watch/WallTouch.DisplayWatch.cs"], { encoding: "utf8" });
    const hash = createHash("sha256").update(source).digest("hex");

    expect(attributes.trim()).toBe("native/display-watch/WallTouch.DisplayWatch.cs: eol: lf");
    expect(source.includes(13)).toBe(false);
    expect(hash).toBe("d45ca6bf6e09e5e37aa4534e37a293c5f585f7580f0de8e118c29e8176086901");
    expect(hash).toBe(manifest.sourceSha256);
  });
});

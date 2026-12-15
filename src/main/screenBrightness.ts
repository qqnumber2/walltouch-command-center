import { execFile } from "node:child_process";
import type { ScreenBrightness } from "../shared/screenControls";
import { ddcBrightnessScript } from "./ddcBrightness";

type Run = (script: string) => Promise<string>;
const runPowerShell: Run = script => new Promise((resolve, reject) => {
  execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
    { windowsHide: true, timeout: 8000, maxBuffer: 16_384 }, (error, stdout) => error ? reject(error) : resolve(stdout.trim()));
});

/** Probe the primary monitor's DDC/CI first, then active built-in WMI. */
export class ScreenBrightnessService {
  private backend: "ddc" | "wmi" | "software" = "software";
  private state: ScreenBrightness = { mode: "software", percent: 100, description: "Software dimming · WallTouch interface only. Native apps and monitor backlight are unchanged." };
  private initialized = false;
  private pending: Promise<ScreenBrightness> | undefined;
  constructor(private readonly run: Run = runPowerShell, private readonly platform = process.platform) {}
  async get(): Promise<ScreenBrightness> {
    if (this.initialized) return this.state;
    if (this.pending) return this.pending;
    this.pending = this.detect();
    return this.pending;
  }
  private async detect(): Promise<ScreenBrightness> {
    try {
      if (this.platform === "win32") {
        try {
          const ddc = await this.run(ddcBrightnessScript + "[WallTouchMonitor]::Brightness(-1)");
          if (/^\d+$/.test(ddc)) {
            this.backend = "ddc";
            this.state = { mode: "hardware", percent: Math.max(10, Math.min(100, Number(ddc))), description: "Monitor backlight brightness · DDC/CI" };
            this.initialized = true;
            return this.state;
          }
        } catch { /* Try the built-in display interface next. */ }
        const result = await this.run("$ErrorActionPreference='Stop'; $b=@(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness | Where-Object Active); $m=@(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods | Where-Object Active); if($b.Count -eq 1 -and $m.Count -eq 1 -and $b[0].InstanceName -eq $m[0].InstanceName){[int]$b[0].CurrentBrightness}");
        if (/^\d+$/.test(result)) {
          this.backend = "wmi";
          this.state = { mode: "hardware", percent: Math.max(10, Math.min(100, Number(result))), description: "Built-in display backlight brightness" };
        }
      }
    } catch { /* Unsupported or inaccessible monitor: retain software fallback. */ }
    this.initialized = true;
    return this.state;
  }
  async set(percent: number): Promise<ScreenBrightness> {
    if (!Number.isInteger(percent) || percent < 10 || percent > 100) throw new Error("Invalid brightness");
    await this.get();
    if (this.backend === "ddc") {
      const actual = await this.run(ddcBrightnessScript + `[WallTouchMonitor]::Brightness(${percent})`);
      if (!/^\d+$/.test(actual)) throw new Error("Brightness readback failed");
      percent = Math.max(10, Math.min(100, Number(actual)));
    } else if (this.backend === "wmi") {
      await this.run(`$ErrorActionPreference='Stop'; $m=@(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods | Where-Object Active); if($m.Count -ne 1){throw 'Display changed'}; $r=Invoke-CimMethod -InputObject $m[0] -MethodName WmiSetBrightness -Arguments @{Timeout=[uint32]0;Brightness=[byte]${percent}}; if($r.ReturnValue -ne 0){throw 'Brightness failed'}`);
    }
    this.state = { ...this.state, percent };
    return this.state;
  }
}

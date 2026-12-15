import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const source = resolve("scripts/perf/WallTouch.NativeTouchInjection.cs");

function runProbe(mode) {
  const escaped = source.replaceAll("'", "''");
  const method = mode === "tap" ? "ExecuteTap" : "ExecuteSwipe";
  const command = [
    `Add-Type -Path '${escaped}'`,
    "$coordinates = [int[]]@(100, 200, 300)",
    "$flags = [Collections.Generic.List[uint32]]::new()",
    "$send = [Action[int,int,uint32]]{ param($x,$y,$flag); $flags.Add($flag); if($flags.Count -eq 2){ throw 'injected failure' } }",
    "$sleep = [Action[int]]{ param($milliseconds) }",
    "$pending = [Threading.Tasks.TaskCompletionSource[string]]::new()",
    `try { [WallTouch.ContactExecution]::${method}($coordinates, $pending.Task, $send, $sleep) } catch {}`,
    "[ordered]@{ flags=@($flags); coordinates=@($coordinates) } | ConvertTo-Json -Compress"
  ].join("; ");
  return spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command], {
    encoding: "utf8", timeout: 15_000
  });
}

describe("native touch contact execution", () => {
  it.each(["tap", "swipe"])("ends a %s with POINTER_FLAG_UP and zeroes the active coordinate buffer after an injected failure", (mode) => {
    const result = runProbe(mode);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    const probe = JSON.parse(result.stdout.trim());
    expect(probe.flags.at(-1)).toBe(0x00040000);
    expect(probe.coordinates).toEqual([0, 0, 0]);
  });
});

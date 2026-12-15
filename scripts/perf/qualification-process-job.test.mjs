import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

const temporary = [];
const library = resolve("scripts/perf/qualification-process-job.ps1");

afterEach(async () => Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true }))));

describe("qualification process job", () => {
  it("contains a suspended root before it can spawn and proves the complete job is empty on cleanup", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-process-job-"));
    temporary.push(root);
    const childScript = join(root, "child.ps1");
    const pidFile = join(root, "pids.txt");
    await writeFile(childScript, [
      "param([string]$PidFile)",
      "$grandchild = Start-Process powershell.exe -ArgumentList @('-NoProfile','-NonInteractive','-Command','Start-Sleep -Seconds 60') -PassThru -WindowStyle Hidden",
      "[IO.File]::WriteAllText($PidFile, \"$PID,$($grandchild.Id)\")",
      "Start-Sleep -Seconds 60"
    ].join("\r\n"), "utf8");
    const quote = (value) => value.replaceAll("'", "''");
    const command = [
      `. '${quote(library)}'`,
      "$job = New-WallTouchQualificationProcessJob",
      `$rootProcess = Start-WallTouchQualificationJobProcess -Job $job -FileName 'powershell.exe' -Arguments '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${quote(childScript)}" -PidFile "${quote(pidFile)}"' -WorkingDirectory '${quote(root)}' -Environment @{}`,
      `$deadline = [DateTime]::UtcNow.AddSeconds(5); while(-not (Test-Path -LiteralPath '${quote(pidFile)}')) { if([DateTime]::UtcNow -ge $deadline){ throw 'pid timeout' }; Start-Sleep -Milliseconds 25 }`,
      `$pids = @(([IO.File]::ReadAllText('${quote(pidFile)}') -split ',') | ForEach-Object { [int]$_ })`,
      "$countBefore = Get-WallTouchQualificationJobProcessCount -Job $job",
      "Stop-WallTouchQualificationProcessJob -Job $job -TimeoutMs 5000",
      "$rootProcess.Dispose()",
      "$exitDeadline = [DateTime]::UtcNow.AddSeconds(2); do { $aliveIds = @($pids | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue }); if($aliveIds.Count -eq 0){ break }; Start-Sleep -Milliseconds 20 } while([DateTime]::UtcNow -lt $exitDeadline)",
      "$alive = @($pids | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue }).Count",
      "[ordered]@{ countBefore=$countBefore; aliveAfter=$alive } | ConvertTo-Json -Compress"
    ].join("; ");

    const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command], {
      encoding: "utf8", timeout: 15_000
    });
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(JSON.parse(result.stdout.trim())).toMatchObject({ aliveAfter: 0 });
    expect(JSON.parse(result.stdout.trim()).countBefore).toBeGreaterThanOrEqual(2);
    expect(await readFile(pidFile, "utf8")).toMatch(/^\d+,\d+$/);
  });
});

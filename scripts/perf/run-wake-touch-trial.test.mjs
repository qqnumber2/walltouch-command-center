import { access, mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const script = resolve("scripts/perf/run-wake-touch-trial.ps1");

function powershell(args, options = {}) {
  return spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, ...args], { encoding: "utf8", ...options });
}

describe("wake touch trial runner", () => {
  it("rejects every count except exactly 100 before connecting", () => {
    const result = powershell(["-Cycles", "99", "-PipeName", "walltouch-qualification", "-OutputPath", "artifacts/touch/rejected.json"]);
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}\n${result.stderr}`).toMatch(/exactly 100/i);
  });

  it("guides 100 cycles and atomically retains only a passing aggregate export", async () => {
    const fakeBin = await mkdtemp(join(tmpdir(), "walltouch-fake-node-"));
    const counter = join(fakeBin, "counter.txt");
    await writeFile(counter, "0\n");
    await writeFile(join(fakeBin, "node.cmd"), `@echo off\r\nset /p COUNT=<"${counter}"\r\nset /a CONTACTS=COUNT\r\nset /a COUNT=COUNT+1\r\n>"${counter}" echo %COUNT%\r\necho {"schemaVersion":"walltouch-touch-trials-v1","totals":{"wakeContacts":%CONTACTS%,"wakeCommandCommits":0}}\r\n`);
    const output = `artifacts/touch/wake-runner-test-${process.pid}.json`;
    await mkdir(resolve("artifacts/touch"), { recursive: true });
    const result = powershell(["-Cycles", "100", "-PipeName", "walltouch-qualification", "-OutputPath", output], {
      input: "\n".repeat(100),
      env: { ...process.env, PATH: `${fakeBin};${process.env.PATH}` },
      timeout: 20_000
    });
    try {
      expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
      expect(JSON.parse(await readFile(resolve(output), "utf8")).totals).toEqual({ wakeContacts: 100, wakeCommandCommits: 0 });
      expect((await readFile(counter, "utf8")).trim()).toBe("101");
    } finally {
      await rm(resolve(output), { force: true });
      await rm(fakeBin, { recursive: true, force: true });
    }
  }, 20_000);

  it("rejects a pre-existing global total that does not prove one new contact per prompted cycle", async () => {
    const fakeBin = await mkdtemp(join(tmpdir(), "walltouch-fake-node-"));
    const aggregate = JSON.stringify({ schemaVersion: "walltouch-touch-trials-v1", totals: { wakeContacts: 100, wakeCommandCommits: 0 } });
    await writeFile(join(fakeBin, "node.cmd"), `@echo off\r\necho ${aggregate}\r\n`);
    const output = `artifacts/touch/wake-runner-preexisting-${process.pid}.json`;
    const result = powershell(["-Cycles", "100", "-PipeName", "walltouch-qualification", "-OutputPath", output], {
      input: "\n".repeat(100),
      env: { ...process.env, PATH: `${fakeBin};${process.env.PATH}` },
      timeout: 20_000
    });
    try {
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}\n${result.stderr}`).toMatch(/baseline|distinct|increment|cycle/i);
      await expect(readFile(resolve(output), "utf8")).rejects.toThrow();
    } finally {
      await rm(resolve(output), { force: true });
      await rm(fakeBin, { recursive: true, force: true });
    }
  });

  it("fails the exact cycle where the aggregate does not advance by one", async () => {
    const fakeBin = await mkdtemp(join(tmpdir(), "walltouch-fake-node-"));
    const counter = join(fakeBin, "counter.txt");
    await writeFile(counter, "0\n");
    await writeFile(join(fakeBin, "node.cmd"), `@echo off\r\nset /p COUNT=<"${counter}"\r\nset /a COUNT=COUNT+1\r\n>"${counter}" echo %COUNT%\r\nif %COUNT%==1 (echo {"schemaVersion":"walltouch-touch-trials-v1","totals":{"wakeContacts":0,"wakeCommandCommits":0}}) else (echo {"schemaVersion":"walltouch-touch-trials-v1","totals":{"wakeContacts":2,"wakeCommandCommits":0}})\r\n`);
    const output = `artifacts/touch/wake-runner-jump-${process.pid}.json`;
    const result = powershell(["-Cycles", "100", "-PipeName", "walltouch-qualification", "-OutputPath", output], {
      input: "\n".repeat(100),
      env: { ...process.env, PATH: `${fakeBin};${process.env.PATH}` },
      timeout: 20_000
    });
    try {
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}\n${result.stderr}`).toMatch(/cycle 1.+exactly one distinct/i);
      await expect(readFile(resolve(output), "utf8")).rejects.toThrow();
    } finally {
      await rm(resolve(output), { force: true });
      await rm(fakeBin, { recursive: true, force: true });
    }
  });

  it("fails closed without retaining output when wake contacts or commits are wrong", async () => {
    const fakeBin = await mkdtemp(join(tmpdir(), "walltouch-fake-node-"));
    await writeFile(join(fakeBin, "node.cmd"), '@echo off\r\necho {"schemaVersion":"walltouch-touch-trials-v1","totals":{"wakeContacts":99,"wakeCommandCommits":1}}\r\n');
    const output = `artifacts/touch/wake-runner-failed-${process.pid}.json`;
    const result = powershell(["-Cycles", "100", "-PipeName", "walltouch-qualification", "-OutputPath", output], {
      input: "\n".repeat(100), env: { ...process.env, PATH: `${fakeBin};${process.env.PATH}` }, timeout: 20_000
    });
    try {
      expect(result.status).not.toBe(0);
      await expect(readFile(resolve(output), "utf8")).rejects.toThrow();
    } finally {
      await rm(resolve(output), { force: true });
      await rm(fakeBin, { recursive: true, force: true });
    }
  });

  it("refuses to overwrite a prior wake artifact before connecting to the collector", async () => {
    const output = `artifacts/touch/wake-runner-existing-${process.pid}.json`;
    const absoluteOutput = resolve(output);
    await mkdir(resolve("artifacts/touch"), { recursive: true });
    await writeFile(absoluteOutput, "accepted-prior-evidence\n", "utf8");
    try {
      const result = powershell(["-Cycles", "100", "-PipeName", "walltouch-qualification", "-OutputPath", output], { timeout: 5_000 });
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}\n${result.stderr}`).toMatch(/exists|overwrite|prior/i);
      expect(await readFile(absoluteOutput, "utf8")).toBe("accepted-prior-evidence\n");
    } finally {
      await rm(absoluteOutput, { force: true });
    }
  });

  it("rejects a redirected ancestor without creating directories outside artifacts touch", async () => {
    const outside = await mkdtemp(join(tmpdir(), "walltouch-wake-outside-"));
    const link = resolve(`artifacts/touch/wake-runner-junction-${process.pid}`);
    await mkdir(resolve("artifacts/touch"), { recursive: true });
    await symlink(outside, link, "junction");
    try {
      const output = `${link.replaceAll("\\", "/")}/nested/wake.json`;
      const result = powershell(["-Cycles", "100", "-PipeName", "walltouch-qualification", "-OutputPath", output], { timeout: 5_000 });
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}\n${result.stderr}`).toMatch(/reparse|redirect|ancestor/i);
      await expect(access(join(outside, "nested"))).rejects.toThrow();
    } finally {
      await unlink(link);
      await rm(outside, { recursive: true, force: true });
    }
  });
});

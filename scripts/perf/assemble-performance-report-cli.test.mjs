import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { parseAssemblyArgs } from "./assemble-performance-report-cli.mjs";

const temporary = [];
const script = resolve("scripts/perf/assemble-performance-report-cli.mjs");

afterEach(async () => Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true }))));

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), "walltouch-report-cli-"));
  temporary.push(root);
  return { root, input: join(root, "evidence.json"), output: join(root, "report.json") };
}

describe("assemble-performance-report CLI", () => {
  it("parses one exact input and output pair", () => {
    expect(parseAssemblyArgs(["--input", "evidence.json", "--output", "report.json"])).toEqual({
      input: resolve("evidence.json"),
      output: resolve("report.json")
    });
  });

  it("requires exactly one input and output and never overwrites an existing report", async () => {
    const paths = await workspace();
    await writeFile(paths.input, "{}", "utf8");
    await writeFile(paths.output, "owned", "utf8");
    const duplicate = spawnSync(process.execPath, [script, "--input", paths.input, "--output", paths.output], { encoding: "utf8" });
    expect(duplicate.status).not.toBe(0);
    expect(await readFile(paths.output, "utf8")).toBe("owned");

    for (const args of [[], ["--input", paths.input], ["--input", paths.input, "--input", paths.input, "--output", join(paths.root, "next.json")], ["--unknown", paths.input, "--output", join(paths.root, "next.json")]]) {
      expect(spawnSync(process.execPath, [script, ...args], { encoding: "utf8" }).status).not.toBe(0);
    }
  });

  it("rejects oversized and malformed evidence before assembly", async () => {
    const paths = await workspace();
    await writeFile(paths.input, Buffer.alloc((16 * 1024 * 1024) + 1, 0x20));
    expect(spawnSync(process.execPath, [script, "--input", paths.input, "--output", paths.output], { encoding: "utf8" }).status).not.toBe(0);
    await writeFile(paths.input, "{", "utf8");
    expect(spawnSync(process.execPath, [script, "--input", paths.input, "--output", paths.output], { encoding: "utf8" }).status).not.toBe(0);
  });
});

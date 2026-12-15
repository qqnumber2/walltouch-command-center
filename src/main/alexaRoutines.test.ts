// @vitest-environment node
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AlexaRoutines } from "./alexaRoutines";

it("only dispatches a single saved trigger and never returns the token", async () => {
  const dir = await mkdtemp(join(tmpdir(), "jarvis-alexa-"));
  const fetcher = vi.fn(async () => Response.json({ success: true }));
  const encryption = { isAvailable: () => true,
    encrypt: async (text: string) => Buffer.from(text).reverse(),
    decrypt: async (bytes: Uint8Array) => Buffer.from(bytes).reverse().toString() };
  const file = join(dir, "settings.bin"), service = new AlexaRoutines(file, encryption, fetcher);
  try {
    const saved = await service.run({ action: "save", token: "private-token", routines: [{ name: "Movie time", device: "trigger-12" }] });
    expect(JSON.stringify(saved)).not.toContain("private-token");
    expect(await readFile(file, "utf8")).not.toContain("private-token");
    await expect(service.run({ action: "run", name: "something else" })).rejects.toThrow(/find/);
    expect(fetcher).not.toHaveBeenCalled();
    expect((await service.run({ action: "run", name: "movie time" })).message).toMatch(/sent/);
    expect(fetcher).toHaveBeenCalledExactlyOnceWith("https://api-v3.voicemonkey.io/trigger", expect.objectContaining({ method: "POST", body: '{"device":"trigger-12"}' }));
    fetcher.mockResolvedValueOnce(Response.json({ success: false }));
    await expect(service.run({ action: "run", name: "movie time" })).rejects.toThrow(/confirm/);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await service.run({ action: "forget" });
    expect((await service.run({ action: "get" })).configured).toBe(false);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

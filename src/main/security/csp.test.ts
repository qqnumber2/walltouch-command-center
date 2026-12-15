import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
// @ts-expect-error The production build validator is an ESM JavaScript module.
import { validateBuiltRendererCsp } from "../../../scripts/validate-renderer-csp.mjs";

describe("local renderer Content Security Policy", () => {
  it.each(["shell", "dock", "audio"] as const)("uses a deny-first %s policy with explicit document capability denials", async (entry) => {
    const policy = await readPolicy(entry);

    expect(policy.get("default-src")).toEqual(["'none'"]);
    expect(policy.get("object-src")).toEqual(["'none'"]);
    expect(policy.get("base-uri")).toEqual(["'none'"]);
    expect(policy.get("frame-src")).toEqual(["'none'"]);
    expect(policy.get("form-action")).toEqual(["'none'"]);
    expect(policy.has("frame-ancestors")).toBe(false);
  });

  it.each(["shell", "dock", "audio"] as const)("allows only local scripts and connections in %s", async (entry) => {
    const policy = await readPolicy(entry);

    expect(policy.get("script-src")).toEqual(["'self'"]);
    expect(policy.get("connect-src")).toEqual(["'self'"]);
    expect([...policy.values()].flat()).not.toContain("'unsafe-eval'");
  });

  it("gives the audio host no image, style, font, frame, object, or form capability", async () => {
    const audio = await readPolicy("audio");
    expect(audio.get("img-src")).toEqual(["'none'"]);
    expect(audio.get("style-src")).toEqual(["'none'"]);
    expect(audio.get("font-src")).toEqual(["'none'"]);
    expect(audio.get("media-src")).toEqual(["'self'"]);
  });

  it("allows bundled cinematic video in the shell without enabling remote media", async () => {
    const shell = await readPolicy("shell");
    expect(shell.get("media-src")).toEqual(["'self'"]);
    const dock = await readPolicy("dock");
    expect(dock.get("media-src") ?? dock.get("default-src")).toEqual(["'none'"]);
  });

  it("allows the local media protocol only in the shell image policy", async () => {
    const shell = await readPolicy("shell");
    const dock = await readPolicy("dock");

    expect(shell.get("img-src")).toEqual(["'self'", "walltouch-media:", "data:"]);
    expect(dock.get("img-src")).toEqual(["'self'", "data:"]);
    expect(dock.get("img-src")).not.toContain("walltouch-media:");
  });

  it("validates emitted production HTML and rejects unsafe-eval after bundling", async () => {
    const outputDirectory = await mkdtemp(join(tmpdir(), "walltouch-csp-"));
    const rendererDirectory = join(outputDirectory, "renderer");
    await mkdir(rendererDirectory);
    try {
      for (const entry of ["shell", "dock", "audio", "tv-share"] as const) {
        await copyFile(resolve(`src/renderer/${entry}.html`), join(rendererDirectory, `${entry}.html`));
      }
      await expect(validateBuiltRendererCsp(outputDirectory)).resolves.toBeUndefined();

      const shellPath = join(rendererDirectory, "shell.html");
      const shellHtml = await readFile(shellPath, "utf8");
      await writeFile(shellPath, shellHtml.replace("script-src 'self'", "script-src 'self' 'unsafe-eval'"), "utf8");
      await expect(validateBuiltRendererCsp(outputDirectory)).rejects.toThrow("unsafe-eval");

      await writeFile(shellPath, shellHtml.replace("script-src 'self'", "script-src 'unsafe-eval'; script-src 'self'"), "utf8");
      await expect(validateBuiltRendererCsp(outputDirectory)).rejects.toThrow("duplicate script-src");

      await writeFile(shellPath, shellHtml.replace("script-src 'self'", "SCRIPT-SRC https:; script-src 'self'"), "utf8");
      await expect(validateBuiltRendererCsp(outputDirectory)).rejects.toThrow("duplicate script-src");

      await writeFile(shellPath, shellHtml.replace("form-action 'none'", "form-action 'none'; worker-src blob:"), "utf8");
      await expect(validateBuiltRendererCsp(outputDirectory)).rejects.toThrow("unreviewed worker-src");
    } finally {
      await rm(outputDirectory, { recursive: true, force: true });
    }
  });
});

async function readPolicy(entry: "shell" | "dock" | "audio"): Promise<Map<string, string[]>> {
  const html = await readFile(resolve(`src/renderer/${entry}.html`), "utf8");
  const document = new DOMParser().parseFromString(html, "text/html");
  const content = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content");
  if (!content) throw new Error(`${entry} renderer has no Content Security Policy`);

  return new Map(
    content
      .split(";")
      .map((directive) => directive.trim())
      .filter(Boolean)
      .map((directive) => {
        const [name, ...sources] = directive.split(/\s+/);
        return [name, sources] as const;
      })
  );
}

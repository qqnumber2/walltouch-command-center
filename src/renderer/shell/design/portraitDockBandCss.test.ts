import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(process.cwd(), "src/renderer/shell/design/portrait.css"), "utf8");

describe("portrait two-row dock band", () => {
  it("reserves both dock target rows inside the fixed grid shell", () => {
    expect(css).toMatch(/grid-template-rows:\s*var\(--wt-portrait-band\)\s+minmax\(0,\s*1fr\)\s+var\(--wt-portrait-control-band\)/);
    expect(css).toMatch(/\[data-portrait-dock-rows="2"\][^{]*\{[^}]*--wt-portrait-control-band:\s*calc\(\(var\(--wt-portrait-target\)\s*\*\s*3\)\s*\+\s*\(var\(--wt-portrait-gap\)\s*\*\s*3\)\)/);
  });
});

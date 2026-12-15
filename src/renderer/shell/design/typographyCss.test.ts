import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const designDirectory = resolve(process.cwd(), "src/renderer/shell/design");
const typographyCss = readFileSync(resolve(designDirectory, "typography.css"), "utf8");

describe("bundled Today typography", () => {
  it.each([
    ["WallTouch Inter", "Inter-Variable.woff2", "100 900"],
    ["WallTouch Barlow Condensed", "BarlowCondensed-Regular.woff2", "400"],
    ["WallTouch Manrope", "Manrope-Variable.woff2", "200 800"],
    ["WallTouch Space Grotesk", "SpaceGrotesk-Variable.woff2", "300 700"],
    ["WallTouch Cormorant Garamond", "CormorantGaramond-Variable.woff2", "300 700"]
  ])("registers %s from the checked-in WOFF2 at its supported weight range", (family, filename, weight) => {
    expect(typographyCss).toContain(`font-family: "${family}"`);
    expect(typographyCss).toContain(`url("../../assets/fonts/${filename}") format("woff2")`);
    expect(typographyCss).toContain(`font-weight: ${weight}`);

    const font = readFileSync(resolve(designDirectory, "../../assets/fonts", filename));
    expect(font.subarray(0, 4).toString("ascii")).toBe("wOF2");
    expect(font.byteLength).toBeGreaterThan(10_000);
  });
});

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const shellCss = readFileSync(resolve(process.cwd(), "src/renderer/shell/styles.css"), "utf8");
const interactionCss = readFileSync(resolve(process.cwd(), "src/renderer/shared/interaction/interaction.css"), "utf8");

describe("Arrange Home accessibility CSS", () => {
  it("removes animation and tactile transforms under Reduced Motion", () => {
    expect(shellCss).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation-duration:\s*\.001ms !important/);
    expect(shellCss).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*button\s*\{\s*transform:\s*none !important/);
    expect(interactionCss).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*\.wt-pressable/);
  });

  it("uses system colors and removes selected-card shadow in Forced Colors", () => {
    expect(shellCss).toMatch(/@media \(forced-colors: active\)[\s\S]*\[data-home-module\]\[data-arrange-selected="true"\]/);
    expect(shellCss).toMatch(/@media \(forced-colors: active\)[\s\S]*border-color:\s*Highlight/);
    expect(shellCss).toMatch(/@media \(forced-colors: active\)[\s\S]*box-shadow:\s*none/);
  });

  it("contains the enlarged-text Arrange stage so it cannot paint beneath the control rail", () => {
    expect(shellCss).toMatch(/\[data-portrait-layout="single-column"\] \.arrange-home-dialog\s*\{[^}]*overflow:\s*clip/);
    expect(shellCss).toMatch(/\[data-portrait-layout="single-column"\] \.arrange-home-dialog > \.theme-stage\s*\{[^}]*overflow:\s*auto/);
  });
});

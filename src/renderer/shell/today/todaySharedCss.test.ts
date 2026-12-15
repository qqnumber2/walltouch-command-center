import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const sharedCss = readFileSync(resolve(process.cwd(), "src/renderer/shell/today/today-shared.css"), "utf8");

function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = sharedCss.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  expect(match, `missing CSS rule for ${selector}`).not.toBeNull();
  return match?.[1] ?? "";
}

describe("Today shared interaction spacing", () => {
  it("separates adjacent dense row hit areas by at least 12px", () => {
    const denseRows = rule(".today-dense-rows");
    const gap = denseRows.match(/(?:row-)?gap:\s*([\d.]+)px/)?.[1];

    expect(Number(gap)).toBeGreaterThanOrEqual(12);
    expect(rule(".today-dense-action,\n.today-recipe-action,\n.today-house-action,\n.today-photo-action")).toMatch(/min-height:\s*72px/);
  });

  it("separates the task toggle and task-open targets without shrinking either target", () => {
    const taskRow = rule(".today-task-row");
    const gap = taskRow.match(/(?:column-)?gap:\s*([\d.]+)px/)?.[1];

    expect(Number(gap)).toBeGreaterThanOrEqual(12);
    expect(taskRow).toMatch(/grid-template-columns:\s*72px\s+minmax\(0,\s*1fr\)/);
  });
});

describe("Today bundled font usage", () => {
  it("uses only the bundled editorial family with no system-font substitute", () => {
    const editorial = rule(".today-module-wide-editorial.today-hero-clock");

    expect(editorial).toContain('font-family: "WallTouch Barlow Condensed"');
    expect(editorial).not.toMatch(/sans-serif|system-ui|Segoe UI|Arial/i);
  });
});

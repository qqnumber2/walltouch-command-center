import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { findProductionThemeBoundaryViolations, findThemeBoundaryViolations } from "./themeBoundary";

describe("theme boundary", () => {
  test("scans the configured production source roots", async () => {
    expect(await findProductionThemeBoundaryViolations(resolve("src"))).toEqual([]);
  });
  test("rejects direct comparisons, aliases, switches, and ternaries in forbidden modules", async () => {
    const fixture = await mkdtemp(join(tmpdir(), "walltouch-theme-boundary-"));
    try {
      const file = join(fixture, "navigation.ts");
      await writeFile(file, "const selected = settings.visualTheme; if (selected === 'techno') return true; switch (selected) { case 'deep-space': return false; } return selected === 'nature' ? true : false;");
      expect(await findThemeBoundaryViolations(fixture)).toEqual([file]);
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  });

  test("rejects a switch over a visualTheme alias even without a binary comparison", async () => {
    const fixture = await mkdtemp(join(tmpdir(), "walltouch-theme-boundary-"));
    try {
      const file = join(fixture, "provider.ts");
      await writeFile(file, "const selected = settings.visualTheme; switch (selected) { case 'deep-space': return true; default: return false; }");
      expect(await findThemeBoundaryViolations(fixture)).toEqual([file]);
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  });

  test.each([
    ["loose comparison", "if (settings.visualTheme == 'techno') return true;"],
    ["assignment", "let next; next = settings.visualTheme; return next;"],
    ["destructured alias", "const { visualTheme: selected } = settings; return selected;"],
    ["stable literal", "return 'techno';"]
  ])("rejects %s in a forbidden production module", async (_name, source) => {
    const fixture = await mkdtemp(join(tmpdir(), "walltouch-theme-boundary-"));
    try {
      const file = join(fixture, "audio.ts");
      await writeFile(file, source);
      expect(await findThemeBoundaryViolations(fixture)).toEqual([file]);
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  });

  test("rejects shorthand visualTheme destructuring", async () => {
    const fixture = await mkdtemp(join(tmpdir(), "walltouch-theme-boundary-"));
    try {
      const file = join(fixture, "privacy.ts");
      await writeFile(file, "const { visualTheme } = settings; return visualTheme;");
      expect(await findThemeBoundaryViolations(fixture)).toEqual([file]);
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  });

  test("rejects a conditional-expression theme branch without equality or switch", async () => {
    const fixture = await mkdtemp(join(tmpdir(), "walltouch-theme-boundary-"));
    try {
      const file = join(fixture, "interaction.ts");
      await writeFile(file, "return settings.visualTheme ? enterMode() : leaveMode();");
      expect(await findThemeBoundaryViolations(fixture)).toEqual([file]);
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  });
});

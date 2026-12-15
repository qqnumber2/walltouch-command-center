import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { themeCatalog } from "../../../shared/themeContracts";
import { scenePlansForTheme } from "./scenePlans";

describe("production theme scene placement", () => {
  it("gives every cinematic scene instance an explicit theme-scoped placement", () => {
    const styles = readFileSync(resolve("src/renderer/shell/styles.css"), "utf8");

    for (const theme of themeCatalog) {
      for (const instance of scenePlansForTheme(theme.id).instances("cinematic")) {
        const selector = `.theme-stage-${theme.id} [data-scene-id="${instance.id}"]`;
        expect(styles, `missing placement for ${theme.id}/${instance.id}`).toContain(selector);
      }
    }
  });
});

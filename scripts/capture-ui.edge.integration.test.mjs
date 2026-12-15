import { describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { qualificationDisplayGeometry } from "../src/shared/qualificationDisplayGeometry.mjs";
import { normalizeQualificationFrame, qualificationScreenshotOptions, readPngDimensions } from "./capture-ui.mjs";

const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

describe("real Microsoft Edge qualification capture", () => {
  it("uses the exact 150 percent production options, retains 1440x2561, and crops one row without resampling", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-edge-150-"));
    const rawPath = join(directory, "raw.png");
    const normalizedPath = join(directory, "normalized.png");
    const geometry = qualificationDisplayGeometry("150");
    let browser;
    try {
      browser = await chromium.launch({ executablePath: edgePath, headless: true });
      const context = await browser.newContext({
        viewport: geometry.logicalViewport,
        deviceScaleFactor: geometry.dpr,
        locale: "en-US",
        timezoneId: "America/New_York"
      });
      const page = await context.newPage();
      await page.setContent("<style>html,body{margin:0;width:100%;height:100%;background:linear-gradient(#123456,#abcdef)}</style>");
      const options = qualificationScreenshotOptions(rawPath, geometry);
      expect(options).toEqual({
        path: rawPath,
        clip: { x: 0, y: 0, width: 960, height: 1707 },
        captureBeyondViewport: false
      });
      await page.screenshot(options);
      const rawBytes = await readFile(rawPath);
      expect(readPngDimensions(rawBytes)).toEqual({ width: 1440, height: 2561 });

      const normalizedBytes = await normalizeQualificationFrame({ rawBytes, geometry });
      await writeFile(normalizedPath, normalizedBytes, { flag: "wx" });
      expect(readPngDimensions(normalizedBytes)).toEqual({ width: 1440, height: 2560 });
      expect(geometry.normalization).toEqual({
        method: "crop-bottom-row",
        crop: { left: 0, top: 0, width: 1440, height: 2560 },
        removedBottomRows: 1,
        resampled: false
      });

      const expectedPixels = await sharp(rawBytes).extract(geometry.normalization.crop).raw().toBuffer();
      const normalizedPixels = await sharp(normalizedBytes).raw().toBuffer();
      expect(normalizedPixels.equals(expectedPixels)).toBe(true);
      await context.close();
    } finally {
      if (browser) await browser.close();
      await rm(directory, { recursive: true, force: true });
    }
  }, 60_000);
});

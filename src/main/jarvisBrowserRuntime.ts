import { createRequire } from "node:module";
import { join } from "node:path";
import type { BrowserType, ChromiumBrowser } from "playwright-core";
export function loadJarvisChromium(packaged: boolean, resourcesPath: string): BrowserType<ChromiumBrowser> {
  const require = createRequire(import.meta.url);
  const runtime = require(packaged ? join(resourcesPath, "browser-automation", "playwright-core", "index.js") : "playwright-core") as { chromium: BrowserType<ChromiumBrowser> };
  return runtime.chromium;
}

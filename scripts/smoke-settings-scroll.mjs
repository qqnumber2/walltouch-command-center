import { chromium } from "playwright-core";

const browser = await chromium.connectOverCDP("http://127.0.0.1:9223");
const pages = browser.contexts().flatMap((context) => context.pages());
const page = pages.find((candidate) => candidate.url().includes("shell.html")) ?? pages[0];

if (!page) throw new Error("No WallTouch shell renderer is available.");

await page.evaluate(async () => window.wallTouch.navigate("settings"));
await page.waitForTimeout(300);

const result = await page.evaluate(() => {
  const stage = document.querySelector(".theme-stage");
  if (!(stage instanceof HTMLElement)) throw new Error("The themed settings stage is missing.");
  const style = getComputedStyle(stage);
  const before = stage.scrollTop;
  stage.scrollTop = 240;
  const after = stage.scrollTop;
  return {
    active: document.querySelector(".portrait-shell")?.getAttribute("data-active-module"),
    clientHeight: stage.clientHeight,
    scrollHeight: stage.scrollHeight,
    overflowY: style.overflowY,
    touchAction: style.touchAction,
    scrolled: after > before
  };
});

const failures = [
  result.active !== "settings" && `expected Settings route, received ${result.active ?? "none"}`,
  result.scrollHeight <= result.clientHeight && "settings content does not overflow its viewport",
  !["auto", "scroll"].includes(result.overflowY) && `settings stage overflow-y is ${result.overflowY}`,
  result.touchAction !== "pan-y" && `settings stage touch-action is ${result.touchAction}`,
  !result.scrolled && "settings stage did not accept a vertical scroll"
].filter(Boolean);

console.log(JSON.stringify(result, null, 2));
process.exit(failures.length === 0 ? 0 : (console.error(failures.join("\n")), 1));

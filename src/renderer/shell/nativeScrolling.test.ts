import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const stylesheets = [
  "today/today-shared.css",
  "home/home-widgets.css",
  "home/home-calendar.css",
  "design/portrait.css",
  "native-scrolling.css"
];

describe("native shell scrolling", () => {
  beforeEach(() => {
    const style = document.createElement("style");
    style.dataset.scrollingTest = "true";
    style.textContent = stylesheets.map(path => readFileSync(resolve(process.cwd(), "src/renderer/shell", path), "utf8")
      .replace(/^@import[^;]+;/gm, "")).join("\n");
    document.head.append(style);
    document.body.innerHTML = `<main data-interface-version="2">
      <div class="today-canvas">
        <div class="home-widgets-host" data-home-editing="false">
          <article class="home-widget-card" data-home-widget="agenda">
            <div class="home-widget-content">
              <section class="today-module today-openable-module today-agenda-list" data-home-calendar-mode="agenda">
                <button class="today-module-open-surface">Open widget</button>
                <div class="today-calendar-toolbar">Calendar</div>
                <div class="today-dense-rows"><button>First event</button><button>Second event</button></div>
              </section>
            </div>
          </article>
          <section class="today-module today-openable-module">
            <button class="today-module-open-surface">Open calendar</button>
            <div class="home-calendar-grid-view"><div class="home-calendar-day-events"><button>Event</button></div></div>
          </section>
        </div>
      </div>
      <dialog open><textarea>Scrollable input</textarea></dialog>
    </main>`;
  });

  afterEach(() => {
    document.body.replaceChildren();
    document.head.querySelector('[data-scrolling-test]')?.remove();
  });

  it("keeps widget content and dense rows vertically scrollable instead of clipping excess content", () => {
    for (const selector of [".home-widget-content", ".today-dense-rows"]) {
      expect(getComputedStyle(document.querySelector(selector)!).overflowY, selector).toBe("auto");
    }
    expect(getComputedStyle(document.querySelector(".today-canvas")!).overflowY).toBe("auto");
  });

  it("lets touches in calendar list gaps land inside the scroll container", () => {
    for (const selector of [".today-dense-rows", ".home-calendar-grid-view", ".home-calendar-day-events"]) {
      expect(getComputedStyle(document.querySelector(selector)!).pointerEvents, selector).toBe("auto");
    }
  });

  it("allows calendar details to chain vertical scrolling to the page at their boundary", () => {
    expect(getComputedStyle(document.querySelector(".home-calendar-day-events")!).overscrollBehaviorY).toBe("auto");
  });

  it("hides scrollbar tracks on pages, widgets, dialogs and inputs without removing scroll overflow", () => {
    for (const selector of [".today-canvas", ".home-widget-content", ".home-calendar-day-events", "dialog", "textarea"]) {
      expect(getComputedStyle(document.querySelector(selector)!).scrollbarWidth, selector).toBe("none");
    }
    expect(getComputedStyle(document.querySelector(".today-canvas")!).overflowY).toBe("auto");
  });

  it("leaves the widget editing overlay in charge of touches", () => {
    document.querySelector(".home-widgets-host")!.setAttribute("data-home-editing", "true");
    document.querySelector(".home-widget-card")!.setAttribute("data-editing", "true");
    expect(getComputedStyle(document.querySelector(".home-widget-content")!).pointerEvents).toBe("none");
    expect(getComputedStyle(document.querySelector(".today-dense-rows")!).pointerEvents).toBe("none");
  });
});

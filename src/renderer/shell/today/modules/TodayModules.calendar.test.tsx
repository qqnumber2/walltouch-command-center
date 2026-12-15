import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { HomeCalendarWidgetProvider } from "../../home/HomeCalendarWidgetContext";
import { createTodayInteractions } from "../TodayInteractions";
import { todayProofNow, todayProofSnapshot } from "../TodayProofFixture";
import { buildTodayViewModel } from "../TodayViewModel";
import { AgendaList } from "./TodayModules";

const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot });
const interactions = createTodayInteractions({ openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() });
const compactCss = ["src/renderer/shell/today/today-shared.css", "src/renderer/shell/home/home-widgets.css", "src/renderer/shell/home/home-calendar.css"]
  .map(file => readFileSync(resolve(process.cwd(), file), "utf8").replace(/^@import[^;]+;\s*/gm, "")).join("\n");

describe("AgendaList Home calendar modes", () => {
  it("preserves Agenda while exposing direct Home calendar mode actions", () => {
    const changeMode = vi.fn();
    render(<HomeCalendarWidgetProvider mode="agenda" disabled={false} changeMode={changeMode} refreshKey="one" now={todayProofNow} timeZone="America/New_York"><AgendaList schedule={model.schedule} interactions={interactions} variant="glass" /></HomeCalendarWidgetProvider>);
    expect(screen.getByRole("heading", { name: "Agenda" })).toBeVisible();
    const picker = screen.getByRole("group", { name: "Home calendar widget shows" });
    expect(screen.getByRole("button", { name: "Agenda" })).toHaveAttribute("aria-pressed", "true");
    expect([...picker.querySelectorAll("button")].map(button => button.textContent)).toEqual(["Agenda", "7 days", "Month"]);
    fireEvent.click(screen.getByRole("button", { name: "7 days" }));
    expect(changeMode).toHaveBeenCalledWith("week");
    expect(screen.getByRole("button", { name: `Open calendar item ${model.schedule.entries[0]!.title}` })).toBeVisible();
  });

  it("keeps summary strips as summaries even when the primary calendar is Month", () => {
    render(<HomeCalendarWidgetProvider mode="month" disabled={false} changeMode={() => undefined} refreshKey="one" now={todayProofNow} timeZone="America/New_York"><AgendaList schedule={model.schedule} interactions={interactions} variant="summary-strip" /></HomeCalendarWidgetProvider>);
    expect(screen.getByLabelText("Now, next, and later")).toBeVisible();
    expect(screen.queryByRole("group", { name: "Home calendar widget shows" })).not.toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

  it("lets a theme declare its sole summary strip as the primary calendar", () => {
    render(<HomeCalendarWidgetProvider mode="month" disabled={false} changeMode={() => undefined} refreshKey="one" now={todayProofNow} timeZone="America/New_York"><AgendaList primaryCalendar schedule={model.schedule} interactions={interactions} variant="summary-strip" /></HomeCalendarWidgetProvider>);
    expect(screen.getByRole("button", { name: "Month" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("grid", { name: "Month calendar" })).toBeVisible();
    expect(screen.queryByLabelText("Now, next, and later")).not.toBeInTheDocument();
  });

  it("reserves a readable event row in a custom height-two Agenda card", () => {
    const stylesheet = document.createElement("style");
    stylesheet.textContent = compactCss;
    document.head.append(stylesheet);
    try {
      const view = render(<article className="home-widget-card" data-home-widget="calendar" data-widget-height="2"><div className="home-widget-content"><HomeCalendarWidgetProvider mode="agenda" disabled={false} changeMode={() => undefined} refreshKey="one" now={todayProofNow} timeZone="America/New_York"><AgendaList schedule={{ ...model.schedule, entries: model.schedule.entries.slice(0, 1) }} interactions={interactions} variant="glass" /></HomeCalendarWidgetProvider></div></article>);
      const agenda = view.container.querySelector<HTMLElement>('.today-agenda-list[data-home-calendar-mode="agenda"]')!;
      const toolbar = agenda.querySelector<HTMLElement>(".today-calendar-toolbar")!;
      expect(getComputedStyle(agenda).display).toBe("grid");
      expect(getComputedStyle(toolbar).display).toBe("grid");
      expect(getComputedStyle(toolbar).gridTemplateColumns).toContain("minmax(0, 1fr)");
      expect(getComputedStyle(screen.getByRole("heading", { name: "Agenda" })).position).toBe("relative");
      expect(Number.parseFloat(getComputedStyle(screen.getByRole("heading", { name: "Agenda" })).minHeight)).toBeLessThanOrEqual(44);
      expect(screen.getByRole("button", { name: `Open calendar item ${model.schedule.entries[0]!.title}` })).toBeVisible();
    } finally { stylesheet.remove(); }
  });
});

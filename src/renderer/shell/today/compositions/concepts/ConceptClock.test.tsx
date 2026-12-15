import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HomeThemedClock } from "../../../home/HomeThemedClock";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { buildTodayViewModel } from "../../TodayViewModel";
import { ConceptClock } from "./ConceptClock";

afterEach(cleanup);
const hero = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot }).hero;

describe("ConceptClock", () => {
  it("updates time and date together across midnight in the supplied timezone", () => {
    const view = render(<ConceptClock hero={hero} theme="solstice" now={new Date("2026-09-16T03:59:00Z")} timeZone="America/New_York" />);
    expect(screen.getByRole("timer", { name: "Current time, 11:59 PM" })).toHaveAttribute("datetime", "2026-09-16T03:59:00.000Z");
    expect(screen.getByLabelText("Current date and time")).toHaveTextContent("Tuesday, September 15, 2026");
    view.rerender(<ConceptClock hero={hero} theme="solstice" now={new Date("2026-09-16T04:00:00Z")} timeZone="America/New_York" />);
    expect(screen.getByRole("timer", { name: "Current time, 12:00 AM" })).toBeVisible();
    expect(screen.getByLabelText("Current date and time")).toHaveTextContent("Wednesday, September 16, 2026");
  });

  it("uses Orbital's 24 hour clock without changing the supplied timezone", () => {
    const view = render(<ConceptClock hero={hero} theme="orbital" now={new Date("2026-09-16T00:20:00Z")} timeZone="America/Los_Angeles" />);
    expect(screen.getByRole("timer", { name: "Current time, 17:20" })).toHaveTextContent("17:20");
    expect(screen.getByTitle("Tuesday, September 15, 2026")).toHaveTextContent("TUE 15 SEP 2026");
    view.rerender(<ConceptClock hero={hero} theme="orbital" now={new Date("2026-09-16T07:00:00Z")} timeZone="America/Los_Angeles" />);
    expect(screen.getByRole("timer", { name: "Current time, 00:00" })).toHaveTextContent("00:00");
    expect(screen.getByTitle("Wednesday, September 16, 2026")).toHaveTextContent("WED 16 SEP 2026");
  });

  it("renders updated Studio digits as readable DOM on the blank flipclock tiles", () => {
    const view = render(<ConceptClock hero={hero} theme="studio" now={new Date("2026-09-15T17:20:00Z")} timeZone="UTC" />);
    expect(screen.getByRole("timer", { name: "Current time, 5:20 PM" })).toHaveTextContent("5:20PM");
    view.rerender(<ConceptClock hero={hero} theme="studio" now={new Date("2026-09-15T17:21:00Z")} timeZone="UTC" />);
    expect(screen.getByRole("timer", { name: "Current time, 5:21 PM" })).toHaveTextContent("5:21PM");
  });

  it.each([
    ["12", "AM", "00:07"], ["12", "PM", "12:07"], ["5", "PM", "17:07"]
  ])("converts model time %s %s for the movable Orbital clock", (hour, period, expected) => {
    render(<HomeThemedClock visualTheme="orbital" hero={{ ...hero, time: `${hour}:07 ${period}`, timeParts: [
      { type: "hour", value: hour }, { type: "literal", value: ":" }, { type: "minute", value: "07" },
      { type: "literal", value: " " }, { type: "dayPeriod", value: period }
    ] }} />);
    expect(screen.getByRole("timer", { name: `Current time, ${expected}` })).toHaveTextContent(expected);
    expect(screen.getByTitle(hero.date)).toHaveTextContent("MON 31 AUG 2026");
  });

  it("preserves localized model dates it cannot safely abbreviate", () => {
    render(<ConceptClock theme="orbital" hero={{ ...hero, date: "mardi 15 septembre 2026" }} />);
    expect(screen.getByLabelText("Current date and time")).toHaveTextContent("mardi 15 septembre 2026");
  });

  it("keeps the movable clock connected to model updates when switching concepts", () => {
    const view = render(<HomeThemedClock hero={hero} visualTheme="solstice" />);
    expect(screen.getByLabelText("Current date and time")).toHaveClass("today-hero-clock");
    view.rerender(<HomeThemedClock visualTheme="studio" hero={{ ...hero, time: "23:07", date: "Tuesday, September 15, 2026", timeParts: [
      { type: "hour", value: "23" }, { type: "literal", value: ":" }, { type: "minute", value: "07" }
    ] }} />);
    expect(screen.getByRole("timer", { name: "Current time, 11:07 PM" })).toHaveTextContent("11:07PM");
    expect(screen.getByLabelText("Current date and time")).toHaveTextContent("Tuesday, September 15, 2026");
  });
});

import { describe, expect, it } from "vitest";
import { formatDateOnly, informationConnectionPresentation, informationReasonText } from "./informationPresentation";

describe("information presentation", () => {
  it("formats provider task dates without inventing a time", () => {
    expect(formatDateOnly("2026-09-03", "en-US")).toBe("Thu, Sep 3");
    expect(formatDateOnly(null, "en-US")).toBe("No due date");
  });

  it("keeps successful data quiet through fifteen minutes and marks older cached data", () => {
    const now = new Date("2026-09-02T18:00:00.000Z");

    expect(informationConnectionPresentation({ state: "live", updatedAt: "2026-09-02T17:45:00.000Z" }, now)).toMatchObject({ label: null, aged: false });
    expect(informationConnectionPresentation({ state: "live", updatedAt: "2026-09-02T17:44:00.000Z" }, now)).toMatchObject({ label: "Last synced 16 minutes ago", aged: false });
    expect(informationConnectionPresentation({ state: "stale", updatedAt: "2026-09-01T16:59:59.000Z" }, now)).toMatchObject({ label: "Cached data is over a day old", aged: true });
  });

  it("maps stable provider reasons to friendly renderer-owned copy", () => {
    expect(informationReasonText("authorization-expired")).toBe("Google authorization expired. Reconnect in Settings.");
    expect(informationReasonText("rate-limited")).toBe("Google is temporarily limiting refreshes. Local items remain available.");
    expect(informationReasonText(undefined)).toBeNull();
  });
});

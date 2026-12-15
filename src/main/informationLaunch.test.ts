import { describe, expect, it } from "vitest";
import { isAllowedInformationProviderDestination, resolveInformationApplicationDestination } from "./informationLaunch";

describe("information launch policy", () => {
  it("resolves only code-owned external destinations", () => {
    // Catches a generic renderer-controlled URL/application launcher.
    expect(resolveInformationApplicationDestination("google-calendar-web")).toBe("https://calendar.google.com/calendar/");
    expect(resolveInformationApplicationDestination("google-tasks-web")).toBe("https://tasks.google.com/");
    expect(resolveInformationApplicationDestination("spotify-desktop")).toBe("spotify:");
    expect(resolveInformationApplicationDestination("robinhood-web")).toBe("https://robinhood.com/");
    expect(resolveInformationApplicationDestination("outlook-calendar-web")).toBe("https://outlook.live.com/calendar/");
    expect(resolveInformationApplicationDestination("microsoft-todo-web")).toBe("https://to-do.office.com/");
    expect(resolveInformationApplicationDestination("todoist-web")).toBe("https://app.todoist.com/");
    expect(resolveInformationApplicationDestination("google-photos-web")).toBe("https://photos.google.com/");
    expect(resolveInformationApplicationDestination("onedrive-web")).toBe("https://onedrive.live.com/");
    expect(() => resolveInformationApplicationDestination("https://attacker.test/")).toThrow("INFORMATION_APPLICATION_NOT_LAUNCHABLE");
  });

  it.each([
    "https://calendar.google.com/calendar/event?eid=abc",
    "https://www.google.com/calendar/event?eid=abc"
  ])("accepts an exact stored Calendar destination: %s", (url) => {
    expect(isAllowedInformationProviderDestination(url)).toBe(true);
  });

  it.each([
    "https://calendar.google.com.attacker.test/calendar/event",
    "https://calendar.google.com/other",
    "https://www.google.com/calendar/event/extra",
    "https://user:secret@calendar.google.com/calendar/event"
  ])("rejects cached off-origin, lookalike, or credentialed text: %s", (url) => {
    expect(isAllowedInformationProviderDestination(url)).toBe(false);
  });
});

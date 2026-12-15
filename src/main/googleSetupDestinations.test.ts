import { openGoogleSetupPage } from "./googleSetupDestinations";

describe("Google setup destinations", () => {
  it("opens the selected API page only when requested", async () => {
    const opened: string[] = [];
    const open = async (url: string): Promise<void> => { opened.push(url); };
    expect(opened).toEqual([]);
    await openGoogleSetupPage("calendar-api", open);
    await openGoogleSetupPage("tasks-api", open);
    expect(opened).toEqual([
      "https://console.cloud.google.com/apis/library/calendar-json.googleapis.com",
      "https://console.cloud.google.com/apis/library/tasks.googleapis.com"
    ]);
  });

  it("rejects arbitrary destinations before opening anything", async () => {
    const open = vi.fn();
    await expect(openGoogleSetupPage("https://example.invalid", open)).rejects.toThrow();
    await expect(openGoogleSetupPage("__proto__", open)).rejects.toThrow();
    expect(open).not.toHaveBeenCalled();
  });
});

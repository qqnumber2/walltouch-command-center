import { defaultSettings, rendererSettingsPatchSchema, settingsSchema } from "./contracts";

describe("display idle setting", () => {
  it.each([0, 10, 15, 30, 45, 120])("accepts Never or a retained timed value: %s", (minutes) => {
    expect(settingsSchema.safeParse({ ...defaultSettings, displayOffMinutes: minutes }).success).toBe(true);
    expect(rendererSettingsPatchSchema.safeParse({ displayOffMinutes: minutes }).success).toBe(true);
  });
  it.each([-1, 1, 9, 10.5, 121, null, "0"])("rejects invalid idle values: %s", (minutes) => {
    expect(settingsSchema.safeParse({ ...defaultSettings, displayOffMinutes: minutes }).success).toBe(false);
    expect(rendererSettingsPatchSchema.safeParse({ displayOffMinutes: minutes }).success).toBe(false);
  });
});

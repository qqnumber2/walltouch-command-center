import { defaultSettings, rendererSettingsPatchSchema, settingsSchema, settingsV3Schema } from "./contracts";

it("accepts only the five optional touch effects modes without changing historical preferences", () => {
  expect(settingsSchema.parse(defaultSettings)).toEqual(defaultSettings);
  expect(settingsSchema.parse(defaultSettings)).not.toHaveProperty("touchEffects");
  for (const touchEffects of ["off", "subtle", "lightning", "ink", "silver"]) {
    expect(rendererSettingsPatchSchema.safeParse({ touchEffects }).success).toBe(true);
    expect(settingsSchema.parse({ ...defaultSettings, touchEffects })).toEqual({ ...defaultSettings, touchEffects });
  }
  expect(rendererSettingsPatchSchema.safeParse({ touchEffects: "vibration" }).success).toBe(false);
  expect(rendererSettingsPatchSchema.safeParse({ touchEffects: null }).success).toBe(false);
  expect(settingsV3Schema.safeParse({ ...defaultSettings, version: 3, touchEffects: "off" }).success).toBe(false);
});

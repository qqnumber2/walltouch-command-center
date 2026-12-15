export function instrumentationRootAttributes(enabled: boolean): Readonly<Record<string, string>> {
  return enabled ? { "data-qualification-diagnostics": "enabled" } : {};
}

export function shouldRequestIdleDisplayOff({ displayOffMinutes, idleSeconds, cookingActive, displayOffRequested }: {
  displayOffMinutes: number;
  idleSeconds: number;
  cookingActive: boolean;
  displayOffRequested: boolean;
}): boolean {
  return displayOffMinutes > 0 && !cookingActive && !displayOffRequested && idleSeconds >= displayOffMinutes * 60;
}

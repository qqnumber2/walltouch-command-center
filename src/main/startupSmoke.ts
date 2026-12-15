export interface StartupSmokeReadinessDependencies {
  provisioning: Promise<void>;
  checkPreload(): Promise<boolean>;
}

export async function waitForStartupSmokeReadiness({
  provisioning,
  checkPreload
}: StartupSmokeReadinessDependencies): Promise<void> {
  await provisioning;
  if (await checkPreload()) return;
  throw new Error("The shell preload bridge was not exposed.");
}

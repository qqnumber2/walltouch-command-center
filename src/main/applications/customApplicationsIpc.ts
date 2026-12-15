import { customWebsiteApplicationRequestSchema } from "../../shared/applications";
import { applicationCatalogLaunchRequestSchema, type ApplicationCatalogSnapshot } from "../../shared/contracts";
import type { CustomApplications } from "./customApplications";

export function registerCustomApplicationsIpc(
  ipc: { handle(channel: string, handler: (event: unknown, ...args: unknown[]) => unknown): void },
  dependencies: {
    store: CustomApplications;
    assertAuthorized(event: unknown): void;
    pickDesktop(): Promise<string | null>;
    removePreferences(applicationId: string): Promise<void>;
    catalog(): ApplicationCatalogSnapshot;
    changed(): void;
  }
): void {
  const register = (channel: string, count: number, action: (args: unknown[]) => Promise<boolean>) => {
    ipc.handle(channel, async (event, ...args) => {
      try {
        dependencies.assertAuthorized(event);
        if (args.length !== count) throw new Error("CUSTOM_APPLICATION_REQUEST_INVALID");
        if (!await action(args)) return null;
        dependencies.changed();
        return dependencies.catalog();
      } catch { throw new Error("CUSTOM_APPLICATION_REQUEST_FAILED"); }
    });
  };
  register("applications:custom:add-website", 1, async args => {
    await dependencies.store.addWebsite(customWebsiteApplicationRequestSchema.parse(args[0]));
    return true;
  });
  register("applications:custom:pick-desktop", 0, async () => {
    const selected = await dependencies.pickDesktop();
    if (!selected) return false;
    // Picker completion is owner consent; there is no renderer path payload and no launch.
    await dependencies.store.addDesktop(selected);
    return true;
  });
  register("applications:custom:remove", 1, async args => {
    const { applicationId } = applicationCatalogLaunchRequestSchema.parse(args[0]);
    dependencies.store.resolve(applicationId);
    await dependencies.removePreferences(applicationId);
    await dependencies.store.remove(applicationId);
    return true;
  });
}

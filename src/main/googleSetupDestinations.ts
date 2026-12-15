import { googleSetupPageRequestSchema, type GoogleSetupPage } from "../shared/contracts";

const destinations: Readonly<Record<GoogleSetupPage, string>> = {
  project: "https://console.cloud.google.com/projectselector2/home/dashboard",
  "calendar-api": "https://console.cloud.google.com/apis/library/calendar-json.googleapis.com",
  "tasks-api": "https://console.cloud.google.com/apis/library/tasks.googleapis.com",
  branding: "https://console.cloud.google.com/auth/branding",
  audience: "https://console.cloud.google.com/auth/audience",
  clients: "https://console.cloud.google.com/auth/clients"
};

export async function openGoogleSetupPage(page: unknown, openExternal: (url: string) => Promise<void>): Promise<void> {
  const request = googleSetupPageRequestSchema.parse({ page });
  await openExternal(destinations[request.page]);
}

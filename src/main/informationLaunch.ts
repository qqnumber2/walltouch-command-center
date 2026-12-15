const fixedInformationApplications: Readonly<Record<string, string>> = Object.freeze({
  "google-calendar-web": "https://calendar.google.com/calendar/",
  "google-tasks-web": "https://tasks.google.com/",
  "google-photos-web": "https://photos.google.com/",
  "onedrive-web": "https://onedrive.live.com/",
  "outlook-calendar-web": "https://outlook.live.com/calendar/",
  "microsoft-todo-web": "https://to-do.office.com/",
  "todoist-web": "https://app.todoist.com/",
  "spotify-desktop": "spotify:",
  "robinhood-web": "https://robinhood.com/"
});

/** Main-only fixed destination mapping.  The renderer receives neither these URLs nor a generic launch primitive. */
export function resolveInformationApplicationDestination(applicationId: string): string {
  const destination = fixedInformationApplications[applicationId];
  if (!destination) throw new Error("INFORMATION_APPLICATION_NOT_LAUNCHABLE");
  return destination;
}

/** Provider item URLs originate in the local information store and remain narrow even when cached provider text is hostile. */
export function isAllowedInformationProviderDestination(candidate: string): boolean {
  try {
    const url = new URL(candidate);
    if (url.username || url.password) return false;
    return (url.origin === "https://calendar.google.com" && url.pathname.startsWith("/calendar/"))
      || (url.origin === "https://www.google.com" && url.pathname === "/calendar/event");
  } catch {
    return false;
  }
}

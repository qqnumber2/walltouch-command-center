# Samsung Notes integration investigation — September 19, 2026

User wants the notes and to-do lists normally kept on their Samsung device available in WallTouch. Discovery is pending: whether lists are checklists inside Samsung Notes or Samsung Reminder items, whether two-way editing is required, and phone/tablet model plus One UI version. Do not treat Notes checklists as Reminder tasks or replace the user's note-taking app without their direction.

Current installed WallTouch remains 0.4.146. No application code, account connection or provider setting was changed during this investigation.

## Verified findings

- Samsung's current notice says OneNote sync is unavailable on One UI 9 and directs users to Samsung Cloud. Older Samsung and Microsoft pages still describe the previous read-only OneNote-feed integration. Do not build a new integration around that feed without verifying availability on the user's device. https://www.samsung.com/us/support/troubleshoot/TSG10013306/
- The previous OneNote feed cannot create, edit or delete Samsung Notes. The Microsoft Graph OneNote API documents notebooks, sections and pages; that is not evidence that Samsung feed notes are exposed as editable OneNote pages. https://support.microsoft.com/en-us/onenote/use-the-onenote-feed-in-microsoft-onenote and https://learn.microsoft.com/en-us/graph/integrate-with-onenote
- Samsung Reminder supports Microsoft To Do synchronization for one selected list. Items must be in the To Do tab/list to sync; Samsung Cloud-only reminders do not automatically appear there. https://support.microsoft.com/en-us/todo/sync-microsoft-to-do-with-the-samsung-reminder-app
- Samsung Notes for Windows can sync through Samsung Cloud, but Samsung says it is optimized for Galaxy Books and may have compatibility issues on other computers. This host is AZW MINI S. No Samsung Notes package was installed when checked. https://www.samsung.com/us/support/answer/ANS10001469/
- Read-only `winget show --id 9NBLGGH43VHV --source msstore` confirms the free official Samsung Electronics app is offered, with the same compatibility caveat. No installation was performed. The installed-app route requires an actual compatibility test and owner Samsung sign-in; it is app access, not native note data inside WallTouch widgets.
- Phone Link can run phone apps on supported Samsung devices on the same Wi-Fi network. It requires device pairing and permissions, and is also app access rather than independent widget synchronization. https://support.microsoft.com/en-us/windows/apps/phonelink/setting-up-apps-in-the-phone-link
- No supported public Samsung Notes synchronization API was found in the official documentation searched. Do not invent an endpoint, use private APIs as if supported, or promise two-way widget sync based on the old OneNote feed.

## Existing WallTouch code

`src/shared/applications.ts` and `src/main/informationLaunch.ts` provide a Microsoft To Do website shortcut. `src/renderer/shell/App.tsx` explicitly tells users these shortcuts do not sync into WallTouch. Native information providers currently cover local and Google records. Microsoft To Do widget sync requires new provider/authentication work; selecting the existing Microsoft task-provider setting alone will not create it.

Continue after the user's answers identify the actual content and required editing workflow. Keep the owner profile, current theme, accounts, layouts and boards intact.

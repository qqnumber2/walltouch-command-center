# Product Gate

Status: ready for master architecture review

## Operating modes

### Ambient mode

Ambient mode is safe to leave visible in a shared room. It may show time, date, weather status, generic connection state, curated news headlines, a selected photo album, and recipe shortcuts. It must not show Robinhood balances, calendar titles or attendees, ChatGPT content, or task text.

### Owner mode

Owner mode enables private app launchers. It has no application PIN. A standard daily Windows account, Windows Hello, a separate protected administrator account, Secure Boot, and Device Encryption or BitLocker are recommended Windows protections, not WallTouch installation requirements. Their absence is advisory on Windows 11 Home and Pro. The shell includes a one-touch Windows Lock command.

WallTouch starts with owner mode locked. Tapping **Unlock private apps** records a short-lived pending request and calls the Windows `LockWorkStation` API. Owner mode is granted only after Electron receives the subsequent Windows `unlock-screen` event for the same signed-in user. A pending request expires after five minutes and is cleared on restart, sleep, user switch, or a second lock event. If that OS-backed flow is unavailable or fails, private tiles remain disabled. An app-entered PIN is never accepted as the security boundary.

Owner mode expires after two minutes without input while a sensitive module is visible. Expiry hides the sensitive window, clears shell-owned clipboard content, restores the ambient Home screen, and requires another owner unlock.

## Provider decisions

No provider is silently assumed. First-run setup asks the owner to choose from explicit adapters.

| Experience | First-release source of truth | Default behavior |
| --- | --- | --- |
| Calendar | Google Calendar, Outlook Calendar, or custom HTTPS URL | Launch the official top-level provider site in an isolated session. Ambient view shows only availability counts if an official API adapter is added later. |
| Robinhood | Robinhood official website only | Private launch to `https://robinhood.com/` in a dedicated Edge app profile. No data extraction, custom balance display, or trading control. |
| News | Curated RSS feeds selected by the owner | Native reader with bounded cache, source labels, timestamps, and external opening for full stories. |
| Photos | One explicitly selected local folder, Google Photos, or OneDrive Photos | Local mode renders only files beneath the chosen folder. Cloud modes launch the official provider site. |
| Tasks | Microsoft To Do, Todoist, Google Tasks, or custom HTTPS URL | Launch the official synchronized service. A later API adapter requires official OAuth and separate approval. |
| Recipes | WallTouch local library | Offline-first local data with export and restore. Remote recipe pages open externally and are never injected into the shell. |
| ChatGPT | ChatGPT official website | Private launch to `https://chatgpt.com/` in its own isolated session. |
| Pokemon | Configured localhost or HTTPS target | Default target is `http://localhost:3000/`. The module must provide a working Home return dock and a clear unavailable state. |

## Launch and return contract

1. Home is the only ambient starting state.
2. A public tile opens with one tap.
3. A sensitive tile is disabled while owner mode is locked. **Unlock private apps** starts the OS-backed `LockWorkStation` flow, and the private tile becomes available only after the matching Windows unlock event.
4. Every provider descriptor has a typed `launchMode`: `externalEdge`, `isolatedElectron`, or `local`. Robinhood defaults to `externalEdge`. Any provider that blocks embedded Chromium or embedded authentication also uses `externalEdge`. Official sites are never iframed into the Home renderer.
5. A WallTouch dock remains visible at the bottom while another experience is open.
6. The dock exposes Home, app switching, Privacy Shield, and Windows Lock with targets that are at least 72 physical pixels on the target display.
7. Home hides the active experience and restores the shell in one tap.
8. Provider crashes, certificate failures, and navigation errors produce a bounded error screen and never terminate the shell.

## Offline and recovery contract

- Home, settings, recipes, the last cached news set, and local photos boot without a network.
- Every cached view shows its last successful refresh time.
- Sensitive financial data is never cached by WallTouch.
- Local writes use transactional or atomic replacement semantics.
- Cache and log directories use the exact caps in the architecture document and expose a storage reset action.
- After three shell crashes during startup, the app opens a safe Home mode without launching provider windows.
- The Windows installer supports clean uninstall without removing user data unless the owner explicitly chooses to remove it. Development NSIS installers are clearly marked unsigned. A signed production installer is a release gate.
- Autostart uses a per-user Windows startup entry and can be disabled in Settings.
- Display dim and off schedules use Windows display controls. Full PC sleep is not enabled by default until USB touch wake is validated on the installed hardware.

## Touch and accessibility gate

- Primary controls are at least 64 by 64 logical pixels with 12-pixel spacing.
- Navigation is in the left and lower reach zones, not only in top corners.
- No action depends on hover or a hidden gesture.
- Destructive actions use confirmation or a visible undo.
- Focus is never hidden by the on-screen keyboard.
- Contrast meets WCAG 2.2 AA, and status is not encoded by color alone.
- Keyboard and Narrator paths remain usable for setup and recovery.
- The actual 27-inch screen must be tested at both 125 and 150 percent Windows scaling.

## Acceptance tests for the first installable slice

- First-run checks continue after every noncritical machine, display, application, weather, local-feature, or startup problem.
- Companion applications, provider sign-ins, and optional Windows improvements do not block the MVP dashboard.
- All eight experiences are represented with honest configured, sign-in-required, unavailable, or ready states.
- Every public experience opens in one tap and returns Home in one tap.
- Every private experience requires owner mode and automatically shields after two idle minutes.
- No third-party origin can access the preload bridge used by local WallTouch pages.
- Browser profiles are isolated per sensitive service.
- Home starts successfully with Wi-Fi disabled.
- A failed provider navigation leaves the dock and Home operational.
- Settings survive a forced app termination.
- The packaged application starts on Windows sign-in and can be disabled from Settings.
- Development checks, unit tests, renderer accessibility checks, production build, and Windows packaging all pass.

# Architecture Proposal

Status: approved for the first installable slice

## Decision

Build WallTouch as an Electron desktop application with a React and TypeScript renderer. Electron is used for Windows packaging, full-screen window ownership, local file access, startup registration, sandboxed local-tool views, external Edge app coordination, and Windows lock or display controls. React supplies the touch shell and first-party modules.

The shell renderer never hosts remote HTML. Provider descriptors use a typed `launchMode` of `externalEdge`, `embeddedLocal`, or `desktopApplication`. Robinhood and the ChatGPT web fallback use dedicated external Edge profiles. Traffic Research Lab and Pokemon Guide use main-owned, sandboxed `WebContentsView` instances constrained to their verified loopback origins; neither receives a preload or WallTouch IPC capability. The primary ChatGPT tile uses a verified desktop application identity. The main process coordinates those surfaces but does not inspect provider DOM content, read cookies, inject scripts, intercept credentials, or expose privileged IPC.

## Process model

| Process or window | Responsibility | Trust level |
| --- | --- | --- |
| Main process | Window lifecycle, validated settings, atomic persistence, local media allowlist, autostart, OS lock, cache quotas | Privileged local code |
| Home renderer | Ambient dashboard, settings, native news, photos, and recipes | Trusted first-party UI with narrow preload bridge |
| Control dock renderer | Home, Switch, Shield, Lock | Trusted first-party UI with a smaller command-only bridge |
| Calendar provider | Official provider page in a dedicated Edge app profile | Untrusted remote content |
| Robinhood provider | Official Robinhood page in a dedicated Edge app profile | Sensitive untrusted remote content |
| Task provider | Official provider page in a dedicated Edge app profile | Sensitive untrusted remote content |
| ChatGPT web fallback | Official ChatGPT page in a dedicated Edge app profile | Sensitive untrusted remote content |
| ChatGPT desktop | Verified current unified or classic package through independently measured package family, publisher, signature kind/status, and App User Model ID, launched by a main-owned App User Model ID | Sensitive native application |
| Traffic Research Lab | Manifest-verified production bundle at fixed loopback origin in a dedicated persistent `WebContentsView` partition | First-party local application without a privileged bridge |
| Pokemon Guide | Verified local server in a dedicated persistent `WebContentsView` partition | First-party local application without a privileged bridge |

## Security boundaries

- `nodeIntegration: false`, `contextIsolation: true`, and `sandbox: true` for every renderer.
- Only first-party local renderers receive a preload bridge.
- IPC channels use explicit schemas and reject unknown keys, protocols, paths, and app identifiers.
- Remote navigation is restricted to each module's declared HTTPS origin set. Embedded local tools accept only the exact credential-free loopback origin supplied by their verified local server; Traffic Research Lab remains fixed at `http://127.0.0.1:47831`.
- New-window requests, downloads, permission prompts, external protocols, certificate errors, context menus, and drag-and-drop default to deny until explicitly handled.
- No secrets are stored in source, renderer state, localStorage, logs, or analytics.
- Local photo access is constrained to an owner-selected folder and validated after path resolution.
- The shell uses a strict Content Security Policy and does not use `unsafe-eval` in production.
- Application provisioning accepts semantic IDs only. The main process owns package IDs, Store sources, executable paths, App User Model IDs, publisher checks, and launch arguments.
- WallTouch never invokes `RunAs`, downloads an installer directly, or accepts an arbitrary application identifier from a renderer.

### Official applications and credential boundary

The one-click installer launches a resumable applications step. The controller verifies Microsoft Edge, ChatGPT Desktop, and the bundled Traffic Research Lab. It attempts exact Windows Package Manager recovery only for missing Edge or ChatGPT. A process interruption, timeout, or Windows policy prompt remains an incomplete state and can be retried. Windows can require owner confirmation in its own surface. WallTouch has no elevated helper and never receives administrator, Store, Edge, ChatGPT, or Robinhood credentials.

Robinhood remains an exact-origin web provider at `https://robinhood.com/` in a dedicated Edge user-data directory. WallTouch does not automate authentication, multi-factor prompts, trading, or account actions. The primary ChatGPT tile uses the verified current unified desktop identity when present. Otherwise it uses OpenAI's official Store identity, which Windows may label ChatGPT Classic during the desktop migration. The renderer cannot supply either identity.

Traffic Research Lab is imported as production output only, with no source, tests, source maps, `node_modules`, Node.js, or Vite runtime. Its provenance manifest and every bundled resource are covered by the compiled resource-manifest digest. The app is served only from `http://127.0.0.1:47831/`. This origin never changes, so IndexedDB scenario saves persist across restarts, repair, and upgrades. A port conflict fails closed without a random-port fallback.

### Navigation policy

`externalEdge` is the default for sensitive providers because WallTouch does not control subsequent navigation inside the user's isolated browser profile. WallTouch validates the configured launch URL against the exact provider descriptor and passes no arbitrary arguments. Before each new Edge process, an unelevated read-only Windows check requires a supported installation path and a valid Microsoft Corporation Authenticode publisher result. Launch fails closed when that evidence is unavailable.

External provider routes use code-owned exact origin sets. The initial sets are:

| Adapter | Content origins | Sign-in origins |
| --- | --- | --- |
| Google Calendar | `https://calendar.google.com` | `https://accounts.google.com` |
| Outlook Calendar | `https://outlook.live.com`, `https://outlook.office.com` | `https://login.live.com`, `https://login.microsoftonline.com` |
| Microsoft To Do | `https://to-do.office.com` | `https://login.live.com`, `https://login.microsoftonline.com` |
| Todoist | `https://app.todoist.com` | `https://todoist.com` |
| ChatGPT | `https://chatgpt.com` | `https://auth.openai.com` |

The check compares the parsed URL's full `origin`, never suffix matching and never a wildcard. A redirect to any other origin is blocked. HTTPS is mandatory for remote providers. `file`, `javascript`, `data`, custom protocols, downloads, permissions, certificate bypasses, and unknown localhost ports are denied. Embedded Pokemon accepts only the origin issued by its verified loopback server; Traffic Research Lab accepts only the exact `http://127.0.0.1:47831` origin. News and recipe source links are validated HTTPS URLs and open in the default browser, never in a privileged window.

### Window and control-dock behavior

All measurements are Electron device-independent pixels. On the target display the provider dock is fixed at the bottom of `workArea`, spans its width, and has a responsive height that produces at least 72 physical-pixel targets at the active DPI. The shell occupies the full work area and renders its own integrated dock, so the separate always-on-top dock is hidden while the shell is visible. Embedded local views are clamped to a renderer-measured placeholder and a main-enforced bottom reserve, leaving the integrated dock and explicit Apps return visible. When an isolated external provider window replaces the shell, the separate dock appears and the provider window is placed above it. That dock uses `alwaysOnTop` at Electron's `screen-saver` level, is visible on all workspaces, cannot take fullscreen, and is recreated automatically if its renderer crashes.

An external Edge app is launched with one semantic provider id, a code-owned exact URL, a code-owned `--user-data-dir` beneath WallTouch user data, `--app=<url>`, `--no-first-run`, and a 128 MB disk-cache limit. No user-controlled command-line fragment is accepted. Edge is never placed in exclusive fullscreen. WallTouch requests bounds above the dock, but this is provisional until the actual Windows and Edge placement test proves that the external content area is respected across launch, restore, maximize, DPI change, and display reconnect. The always-on-top dock remains the deterministic Home path if Edge ignores requested bounds.

Home always wins z-order. A Home tap immediately shows, raises, and focuses the shell. External Edge or desktop applications may remain backgrounded, but each dedicated Edge profile is not reused by another provider. A second tap on the same tile restores its existing provider window when possible. Provider close, process exit, or launch rejection raises the shell and records a redacted status. If an Edge process hands ownership to an existing browser process and cannot be tracked, the dock still provides the deterministic Home path. Lock hides all owned providers before calling `LockWorkStation`. Owner timeout performs the same hide operation before restoring ambient Home.

Shell crash behavior is separate from provider crash behavior. A provider failure never closes the dock or shell. A shell renderer crash is reloaded once; repeated failure enters safe Home. A main-process exit closes the dock and all owned isolated windows. The next startup reads the crash marker and never restores a sensitive provider automatically.

## Domain modules

```text
src/
  main/
    windows/          shell, dock, and provider window lifecycle
    services/         settings, persistence, autostart, display, lock
    security/         navigation allowlists, IPC validation, privacy timer
  preload/
    shell.ts          narrow first-party API
    dock.ts           command-only dock API
  renderer/
    shell/
      app/            Home, setup, settings, owner shield
      modules/        news, photos, recipes
      components/     touch navigation and status primitives
      design/         tokens, typography, motion, accessibility
    dock/             compact always-available navigation UI
  shared/
    contracts/        typed settings, module states, IPC payloads
    adapters/         provider descriptors without credentials
    persistence/      schemas and migrations
```

## Data model

Settings and local module data are versioned JSON documents stored beneath Electron `userData`. Persistence uses the audited `write-file-atomic` package with `fsync: true` and serialized writes. Before replacement, the current validated document is copied to a sibling backup through the same mechanism. After replacement, WallTouch reads, parses, and schema-validates the new file before acknowledging success. Startup loads the primary document, falls back to the validated backup, or uses safe defaults. Unit tests inject failures before temporary write, before rename, after rename, and during concurrent writes. Renderer code receives only validated projections.

News caches store sanitized feed metadata and bounded article summaries. Photos store an allowlisted root path and lightweight thumbnails, never copies of the entire library. Recipes store structured user-authored content plus source links. Provider sessions remain inside their dedicated profile directories and are not copied into application backups.

Exact storage caps are enforced at startup and after every cache write:

- Redacted application logs: five 1 MB files, 5 MB total
- Crash markers and diagnostics: 1 MB total
- News metadata and summaries: 25 MB, 1,000 entries, or 30 days, whichever limit is reached first
- Local photo thumbnails: 250 MB or 2,000 thumbnails, least-recently-used eviction
- Recipe structured data: 50 MB
- Recipe image cache: 250 MB, least-recently-used eviction
- Temporary imports: 100 MB and deleted after completion or 24 hours
- External Edge disk cache: 128 MB per provider profile; WallTouch warns at 512 MB total profile size and offers an explicit sign-out-and-reset action instead of deleting credentials automatically

Original local photos are never copied or counted as WallTouch data.

## Startup and recovery

1. Main process validates the settings and crash marker.
2. If startup has failed three consecutive times, open safe Home mode.
3. Create the full-screen shell and bottom dock without launching any provider.
4. Start the inactivity and display-schedule controllers.
5. Restore local modules from the last valid data copy.
6. Launch a provider only after a user tap.
7. Hide or suspend inactive rich web windows so only one is active on the N100 processor.

## Packaging

- Electron Vite for main, preload, and renderer builds
- Vitest and Testing Library for contracts and touch UI behavior
- Electron Builder with an NSIS per-user Windows installer
- The one-click flow verifies and, when needed, attempts exact Edge and ChatGPT package recovery; incomplete attempts resume through the setup controller
- Development NSIS artifacts are unsigned and include `UNSIGNED-DEV` in the filename and installation documentation
- Production distribution is blocked until the executable and installer are Authenticode-signed with a protected code-signing certificate and the signature is verified in CI and on a clean Windows machine
- Application update support remains disabled until signed update metadata, a protected update source, previous-version retention, failed-update recovery, and tested rollback exist
- A Start Menu shortcut, optional desktop shortcut, and settings-controlled login startup entry
- A deployment guide for the standard Windows account, separate admin, Windows scaling, display schedule, and recovery

The unsigned per-user build exposes no elevation or UAC path. Its bundled PowerShell resource is Check-only and is compared with a build-known SHA-256 digest immediately before execution. Machine remediation opens fixed Windows-owned Settings surfaces. Automatic machine changes require a future signed architecture with a protected privilege boundary.

Package verification opens the complete resource manifest and application ASAR through stable file handles, compares the compiled manifest length and SHA-256, verifies each listed byte count and digest, validates Traffic Research Lab provenance, and rejects extra files, case changes, symlinks, reparse points, source artifacts, and development dependencies. It also requires the application integration markers and rejects elevated, direct-download, renderer-controlled package or launch identity, and Traffic Lab random-port capabilities. Repair preserves validated settings, provider confirmations, local data, and profiles. Default uninstall also preserves user data and dedicated Edge profiles. The development installer remains explicitly unsigned and is not a production distribution.

## UI system direction

Use the established Techno Tactical language as a restrained control system: deep navy surfaces, cyan structural lines, lime confirmation accents, condensed display headings, and large geometric modules. Remove decorative density where it competes with touch clarity. Motion is short and functional, and it is disabled by `prefers-reduced-motion`.

The Home screen uses an asymmetric information hierarchy and a fixed bottom dock instead of eight equally loud tiles. The current module, connection state, privacy mode, and last update are always explicit. Sensitive modules use labels and lock icons, not color alone. The interface must remain readable at 1440p with Windows scaling and from normal standing distance.

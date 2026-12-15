# Master Review Log

This file records product, architecture, implementation, interface, packaging, and hardware gates for WallTouch. A gate passes only when its required evidence exists. A later review can reopen an earlier gate if implementation evidence contradicts the approved design.

## Review 1: Product and risk discovery

Status: approved with constraints

Accepted:

- A touch-first Windows orchestration shell with eight switchable experiences
- Ambient and OS-verified owner modes
- Local offline behavior for Home, recipes, cached news, and selected photos
- Official provider experiences as top-level windows
- Existing cloud services as the source of truth for synchronized calendar and task data
- A separately configured Pokemon application contract

Rejected:

- Third-party iframes
- Robinhood scraping, balance extraction, unofficial APIs, or shell-driven trades
- Capturing provider credentials, two-factor codes, cookies, or OAuth tokens
- A custom app PIN as the private-app security boundary
- Restoring a private provider page after restart
- Claiming synchronization before an official provider or adapter is configured

Product release blockers:

1. Every experience has an honest configured, unavailable, offline, or sign-in-required state.
2. Home remains reachable by touch when a provider is hung or closed.
3. Private content is hidden before owner timeout, screen lock, app switch, crash recovery, or reboot.
4. The shell boots without a network and never shows an unbounded spinner.
5. Provider and Pokemon launch targets are validated from typed descriptors rather than arbitrary renderer input.

## Review 2: Architecture

Status: approved for first installable slice

Decision:

- Electron, React, and TypeScript are approved because the installed Node and Electron toolchain can produce a useful prototype without adding the missing .NET and MSBuild toolchain.
- Native WinUI 3 plus an independent recovery package remains a future hardening option if measured Electron resource use or recovery behavior fails the N100 hardware gate.
- Robinhood uses a dedicated external Edge app profile by default.
- Other providers may use a sandboxed isolated Electron window only when their authentication and navigation behavior passes provider-specific tests. External Edge is the fallback.
- Local data uses schema validation, serialized atomic writes, a validated backup, and bounded storage.
- Development installers are visibly unsigned. Production distribution requires Authenticode signing and a clean-machine signature check.

Architecture evidence required during implementation review:

1. Remote renderers have no preload bridge, Node integration, permission grants, certificate bypass, downloads, or arbitrary navigation.
2. IPC accepts semantic identifiers and schema-validated data, never raw commands, executable paths, or arbitrary provider URLs.
3. Owner unlock is granted only after the expected Windows lock and unlock event sequence.
4. The trusted Home and navigation dock remain responsive when a provider process hangs.
5. Main-process restart never restores private content.
6. Storage fault tests prove primary, backup, and safe-default recovery.

## Review 3: Interface system

Status: approved for the 0.1.0 installable slice

Direction:

- Use the approved Techno Tactical work only as evidence for crisp structure, high contrast, condensed headings, cyan keylines, restrained lime signals, and clear scan paths.
- Do not turn the household hub into a Pokemon or gaming interface.
- Use a bottom dock with a centered Home target unless a physical mounting test demonstrates worse reach than a side rail.
- Use an asymmetric Home hierarchy. Calendar and tasks form the primary Today region, photos and news are glance surfaces, and Robinhood remains an intentionally private launch surface.
- Use opaque concealment for private content. Blur is not a privacy control.
- Avoid hover-only controls, hidden gestures, animated wallpaper, live financial charts on Home, frosted-glass overlays, and per-app brand skins.

Interface gate:

1. Home is one touch from every normal state.
2. Routine targets are at least 72 physical pixels and have at least 12 pixels of separation at the tested display scale.
3. Press feedback begins within 50 milliseconds and routine transitions finish within 220 milliseconds on the N100 target.
4. The UI passes 100, 125, and 150 percent Windows scaling plus 200 percent text size without clipping primary actions.
5. Every module has loading, empty, offline, expired-auth, denied, stale, and retry states.
6. Public Home, task switcher, notifications, shield, and ambient photos reveal no financial, calendar, task, chat, or location details.
7. Reduced Motion, keyboard, Narrator, visible focus, and WCAG 2.2 AA checks pass.

Evidence reviewed on 2026-08-27:

- Settled Home, privacy shield, Settings, Recipes, and Cooking mode captures at 2560 by 1440
- Simulated 100 and 150 percent display scaling without clipped primary actions
- Bottom dock with centered Home and enabled locked-app routes into the trusted verification shield
- Opaque private shield with no app PIN or private-content blur
- Automated axe scan with zero reported violations at the tested Settings state

Deferred to hardware review:

- 200 percent text, Windows high contrast, Narrator, and physical reach at the installed height
- First-touch wake suppression after display dim or off
- Curated ambient-photo mode and long-duration panel behavior

## Review 4: Implementation

Status: approved for the 0.1.0 installable slice

Required evidence:

- Source and dependency review
- TypeScript, lint, unit, accessibility, and production build results
- Security tests for navigation, IPC, profiles, permissions, and owner state
- Manual touch-flow review of every configured and failure state
- Memory, CPU, process-count, and cache measurements

Evidence reviewed on 2026-08-27:

- `npm run check` passed independently: lint, 5 test files, 17 tests, TypeScript, and production build
- Production dependency audit reported zero known vulnerabilities
- Provider descriptors keep Robinhood on its official URL and external Edge launch mode
- Trusted shell and dock use sandboxing, context isolation, no Node integration, restrictive CSP, and schema-validated IPC identifiers
- OS-backed owner state, atomic-storage recovery, bounded shell-crash recovery, and locked-app routing have regression tests
- Round-1 defects were corrected and re-reviewed: locked-app verification path, Cooking Home, honest timer state, explicit Pokemon URL Save, and safe-mode probation
- Final validation re-review confirmed parsed Pokemon protocol, host, and port checks; rejection of embedded credentials, localhost lookalikes, and missing localhost ports; and strict unknown-key rejection for settings patches, recipe input, and crash state

Deferred to the target machine:

- N100 CPU, memory, process-count, cache, and eight-hour soak measurements
- Live Edge provider-profile launch, focus, sign-in, idle shield, and return behavior

## Review 5: Windows package and startup

Status: development package created; clean-machine gate pending

Required evidence:

- Install on a clean Windows 11 standard-user account without developer tools
- Start Menu entry, optional desktop shortcut, per-user autostart toggle, repair, and uninstall
- Safe reboot, forced termination, failed provider launch, and failed startup recovery
- An unsigned-development warning that cannot be mistaken for a production release
- Production signing, update, and rollback remain blocked until their separate security tests pass

Package evidence reviewed on 2026-08-27:

- `WallTouch-Command-Center-0.1.0-UNSIGNED-DEV.exe`
- Size: 113,609,528 bytes
- SHA-256: `2C43778724D20C48076D9E93C4FBC33931A7650791FAF672C7AB3340B2327B03`
- Authenticode status: `NotSigned`, matching the visible `UNSIGNED-DEV` artifact label
- `SHA256SUMS.txt` matches the independently calculated installer hash
- `docs/INSTALL_WINDOWS.md` documents cabling, scaling, installation, first setup, privacy, recovery, uninstall, and the signing limitation

Still blocked:

- Install, repair, autostart, and uninstall on a clean standard-user Windows 11 account without development tools
- SmartScreen and first-launch behavior on the Beelink
- Production Authenticode signing, update metadata, previous-version retention, and tested rollback

## Review 6: Target hardware

Status: blocked until the Pisichen display and Beelink mini PC are available

Required evidence:

- HDMI video and audio plus USB-A to USB-C touch
- Edge and corner touch accuracy at the installed mounting height
- Display dim, off, wake, and overnight schedule
- 100 touch-wake cycles and repeated HDMI and USB reconnects
- Eight-hour N100 soak and 72-hour appliance soak
- No inaccessible Windows prompt, stuck black screen, private-state restore, or runaway process and cache growth

## Review 7: Eleven-theme tactile specification and execution plan

Status: specification and implementation plan approved; implementation not yet started

Approved catalog:

- Calm anchors: Gallery and Prism
- High-detail cinematic worlds: Neon Forge, Starfall, Abyssal Kingdom, Skykeep, and Wildheart
- Earlier illustrated worlds retained independently: Signal Lattice, Bathysphere, Moonlit Archive, and Living Canopy

Approved system boundaries:

- One shared pointer-session kernel, transition coordinator, wake guard, and three-event sound grammar across all themes
- Theme-owned semantic palettes, local optimized art, and closed preplanned scene recipes
- No theme-specific interaction behavior, remote runtime art, executable theme packages, private-data decoration, or provider-page instrumentation
- Portrait 1440 by 2560 reference with 100, 125, and 150 percent Windows scaling plus 200 percent text qualification
- Preview before apply, deterministic phone-like Home arrangement, strict protected regions, and flat fallbacks

Iterative review findings resolved before approval:

1. Registered motion recipes, deterministic illustrated-theme instances, and the ambient performance latch were made exact.
2. Display, audio, security, manifest, DPAPI, accessibility, privacy, and Arrange Home interfaces received executable RED and GREEN gates.
3. The proof-theme hard gate was placed before the other eight immersive themes and now includes the complete interaction, Electron, finite-layout, privacy, accessibility, physical-touch, palm, wake, and N100 performance suites.
4. Windows input-to-visible-response tracing gained a deterministic qualification-only touch workload, WPR and WPA export pipeline, minimum correlated-sample rules, and coordinate-lifetime protections.
5. Qualification-only renderer, preload, IPC, native input, and diagnostic surfaces are excluded from the final release bundle and verified by a bundle inspector.
6. Performance decisions retain canonical tracked reports with measured values, thresholds, verifier versions, source and binary identities, raw hashes, and verdicts.
7. Qualification and release builds share one common source-input hash while retaining distinct, validated profile-specific full hashes and binary hashes.
8. Every theme after the proof collection has its own visual comparison, performance report, master acceptance, and scoped commit gate.

Master verdict:

- Specification review: PASS
- Implementation-plan review: PASS after iterative correction
- Implementation authorization: proceed through Tasks 1 through 22 in order
- Completion claims remain blocked until the task-specific automated, visual, physical, hardware, packaging, and master-review evidence exists

## Review 8: Portrait immersive-interface build gate

Status: implemented; downstream qualification evidence pending

- `legacy`, `qualification`, and `release` are the only compile-time interface profiles. The ordinary build is `legacy`.
- Qualification emits an isolated `dist-qualification` bundle with V2 markers and qualification diagnostics. Release emits an isolated `dist-release` V2 bundle without those diagnostics.
- Main, preload, and renderer bundles embed the same profile, Git commit, dirty-patch hash, common source-input hash, and profile-specific full input hash.
- Each completed build writes `build-manifest.json` after compilation. Its aggregate hash covers every emitted file except the manifest itself, and it lists each emitted-file SHA-256.
- UI capture enforcement remains deferred to Task 11. That task must abort qualification capture unless the compiled qualification directory has V2 and qualification markers plus a valid manifest.

## Review 9: Task 5 tactile pointer kernel and Master Gate A

Status: accepted on 2026-08-30 at `eed668aee6c5425a90f772fdc53bde3478af9629`

Accepted automated evidence:

- Authoritative display metrics are selected independently per window by greatest positive DIP intersection, with deterministic display-ID tie breaking and hard invalidation when no display intersects.
- The renderer bridge carries only strict semantic display and cancellation payloads through the trusted IPC boundary.
- The immutable physical interaction definition, pure pointer reducer, velocity sampler, capture rules, and one-shot terminal authority have focused boundary coverage.
- A renderer-window capture-phase physical-contact coordinator gates reducer admission across controls and background contacts, taints mixed touch, pen, and mouse clusters, bounds retained state, and fails closed on overflow.
- Inactive-owner removal is inert to another active interaction. Active-owner removal revokes once while retaining physical-contact authority. Stream abandonment and renderer teardown are separate operations.
- Press preserves real native click and form behavior. Swipe and Arrange require single-use coordinator authorization before direct commit.
- Reduced Motion permits direct tracking while contact is down, then clears swipe translation immediately on commit, insufficient return, or cancellation. Normal mode retains the 180 ms return.
- Independent review returned READY after all Critical and Important findings were closed.
- Fresh controller verification passed the 15-file, 159-test focused Gate A suite, typecheck, lint, the 32-file, 306-test full suite, and the production legacy build. `git diff --check` and worktree status were clean.

Master Gate A verdict:

- ACCEPTED for the automated Task 5 scope.
- No physical-device, manual accessibility, or performance qualification is implied by this acceptance.

Deferred evidence:

- Physical touchscreen, pen, palm, damp-hand, and wake-contact trials
- Real Windows lock, suspend, reconnect, rotation, and mixed-DPI behavior
- Compositor-presented response latency and N100 performance
- Reduced Motion and Forced Colors visual inspection
- Narrator, keyboard, and touch-keyboard trials
- Full-app target geometry, lower-half placement, multi-hour loops, and soak stability

## Review 10: Task 6 transition, WakeGuard, and audio Master Gate

Status: accepted on 2026-08-30 at code head `d11771dc0d5a5a5cc8c52f5e47798739fa7a20d6`

- Settings persist the explicit sound-choice flag with strict new-install, V1, and legacy-V2 migration behavior.
- Transition and provider coordinators enforce exact duration, conceal-first, cancellation, and prepare/acknowledge ordering contracts.
- The reviewed Windows helper is deterministically compiled with the .NET Framework 64-bit compiler, packaged by hash, supervised with bounded restart, and translated into main-owned fail-closed wake generations.
- Renderer WakeGuard precedes Task 5 pointer admission and preserves the accepted Task 5 invariant suite, including 100 generated wake cycles with zero command commits.
- One hidden sandboxed audio renderer owns the predecoded engine, exact global rolling limit, fixed gain, lifecycle clearing, and deterministic original WAV files.
- Main and preload boundaries use only narrow strict semantic channels with dynamic sender validation. Helper and audio failure do not block the application shell.
- Edge provider launch accepts an `AbortSignal` through the complete async path. Supersession and renderer loss before execution, during Edge discovery, during profile-directory creation, at spawn, and immediately after spawn cannot commit stale provider state; a child that loses the final race is terminated.
- Independent behavior review and independent security review both returned READY after every Critical and Important finding was closed.
- The master agent reviewed the complete 81-file, 6,181-line Task 6 diff and returned ACCEPTED for the automated scope with no open Critical or Important findings.
- Fresh controller verification passed the 23-file, 199-test focused Task 6 suite and the 49-file, 394-test full `npm run check`, including typecheck, lint, audio validation, helper validation, and the legacy production build.
- The deterministic display helper SHA-256 is `cac57edbf808c2af5af77a62ab3f0d45ca33b7851b2b880b9b5b615571e49b91`. The three decoded audio assets total 35,712 bytes and use the fixed 0.08 gain contract.
- Committed-head manifests identify `d11771dc0d5a5a5cc8c52f5e47798739fa7a20d6`: legacy `a629342984295aa665b3711300f205d6988225e5db01a115630425d997daad86`, qualification `be51fa84ead1617085bde4ccdba282fcbe1a56ff6e7d13791da1b99c498d5eb9`, and release `f8755c1eade7261d7f3bec7d9c53f5ef368febf4c94395805fe383463e32133b`.
- `git diff --check` passed and the tracked application worktree was clean.

Master Gate verdict:

- ACCEPTED for the automated Task 6 scope.
- This acceptance does not imply completion of any physical-device, manual accessibility, audiovisual, compositor, or soak gate.

Deferred evidence:

- Physical monitor wake behavior and 100-cycle target-hardware wake trials
- N100 sound-onset and transition latency
- HDMI or installed-output audibility
- Manual keyboard, Narrator, touch-keyboard, Reduced Motion, and Forced Colors review
- Physical palm, damp-hand, edge, and corner trials
- Multi-hour and 72-hour soak qualification

## Review 11: Task 7 portrait Home and ThemeStage Master Gate

Status: accepted on 2026-08-30 at code head `9f5f70bb2246c7deba99301f823c9aa2d16ff580`

- The qualification and release interface uses one 100dvh portrait shell with symmetric fixed bands, a definite stage, twelve equal rows, and a capacity-driven single-column fallback that retains 72-pixel targets, 12-pixel gaps, and a reachable wrapped dock.
- The reserved Arrange Home slot and dock live in a protected lower control rail outside the isolated ThemeStage artwork stack. Task 7 reserves the slot without exposing premature Arrange behavior.
- Header clock and date use one App-owned, minute-aligned timer with a single pending timeout, midnight rollover, semantic `dateTime` values, and cleanup on unmount.
- The complete header remains on one declared static contrast surface. Weather remains absent until a validated location-safe source exists.
- Locked Home structurally conceals private provider, calendar, task, location, weather, and photo metadata while preserving public briefing and recipe density.
- Neither V2 nor legacy Home receives full photo records or renders photo identifiers, filenames, filesystem paths, data URLs, or reversible path tokens. Full photo data remains confined to the dedicated Photos view pending a separately reviewed opaque media capability.
- V2 command controls use the accepted semantic tactile primitives. Legacy and Safe Home preserve their original native behavior. Cooking ingredient checkboxes remain local native checklist state with tactile geometry and no command or provider side effect.
- A fresh Windows worktree with `core.autocrlf=true` retained the audited display-watcher C# source as LF. Its source hash remained `d45ca6bf6e09e5e37aa4534e37a293c5f585f7580f0de8e118c29e8176086901` and its executable hash remained `cac57edbf808c2af5af77a62ab3f0d45ca33b7851b2b880b9b5b615571e49b91`.
- Independent specification and security reviews returned READY after every Critical and Important finding was closed.
- Fresh controller verification passed the 8-file, 55-test focused suite; the inherited 24-file, 246-test Task 6 suite; and the full 55-file, 430-test `npm run check`, including lint, typecheck, deterministic helper and audio validation, and the legacy production build.
- Final manifests identify `9f5f70bb2246c7deba99301f823c9aa2d16ff580`, share common source-input hash `762211357158e23130b8e76a6bd8495b7b744365a84c3324e6641ab7ad9cec07`, and retain distinct bundle hashes: legacy `f9f55053180a69a8e4f903c67337eb268f8e9168490263b97e4fd091304140eb`, qualification `2a1bedaf5986fd01ff7df962144abcfe57d2920a21dbbc16b2e51d9da185b1df`, and release `cdf9830f47a8274f963322763557ffd21bb0e9f27751279caba2236055f0e361`.
- `git diff --check` passed and the tracked WallTouch application source was clean. The inherited sibling `.superpowers` evidence hash remained unchanged and was excluded from the application-source scope.

Master Gate verdict:

- ACCEPTED for the automated Task 7 scope.
- No physical-device, manual accessibility, visual-art, performance, audiovisual, provider-return, or soak qualification is implied by this acceptance.

Deferred evidence:

- Physical 27-inch 1440 by 2560 reach and 72/12 geometry at Windows 100, 125, and 150 percent scaling
- Real 200 percent text visual reflow plus screen reader, keyboard, focus, Forced Colors, and Reduced Motion review
- Touch, pen, palm, damp-hand, edge, corner, and 100-cycle hardware wake trials
- Theme crop, contrast, and protected-region captures
- Compositor and input latency plus N100 CPU, memory, process, cache, and audiovisual measurements
- Live provider-return observation and multi-hour and 72-hour soak qualification

## Review 12: Task 8 deterministic scene runtime Master Gate

Status: accepted on 2026-08-31 at code head `a5d1d1bb3cc752d40909ba4cb0ed8c62f253e69b`

- The closed scene registry contains exactly the eleven approved visual-theme IDs and exact `scene-v1/<theme-id>` plans. Unknown themes, plans, recipes, and mismatched occasional schedule pairs reject instead of falling back.
- Still produces no scene instances. Ambient membership and exact Cinematic totals remain code-owned and bounded to twelve instances.
- Per-recipe motion definitions, easing, phases, full-repeat endpoint holds, alternate return legs, and finite occasional effects are deeply immutable. Only transform and opacity are executable animation properties.
- Production occasional schedules derive independently from one renderer-process seed plus the exact theme and recipe IDs. The fixed review schedules are available only through a closed, validated test mode.
- Scene suppression covers Still, Reduced Motion, Forced Colors, Safe Mode, lock, suspension, renderer visibility, and the process-wide performance latch. Suppression destroys animation, RAF, timer, and occasional-event work; restoration reconstructs declared phases and first delays without hidden-time simulation.
- The process-wide frame latch waits for a complete 5,000-millisecond active window, caps observations at 300, preserves the exact 12-missed/13-missed boundary, rejects invalid or regressing observations, clears rolling samples on suppression, and remains sticky across remounts until renderer restart or diagnostics-only reset.
- Synthetic geometry proof resolves DOM and asset geometry into stage-local physical pixels, applies exact 12-pixel text and 4-pixel focus protection, supports full protected-union subtraction, fails closed on invalid geometry or recipe modes, and conservatively bounds cover crop, focal/grid placement, scale, off-center rotation, orbit, path, and DPR variants.
- Page Drift now arrives visibly at offset `14/24`, steps immediately to opacity zero at the same offset, and remains parked invisibly through offset `1`.
- Independent specification and security reviews returned READY after each Important finding was remediated. The master review returned ACCEPTED with no Critical or Important findings.
- Fresh controller verification passed the 4-file, 53-test focused suite and the full 59-file, 483-test `npm run check`, including lint, typecheck, deterministic helper/audio validation, and the legacy production build. The final legacy bundle hash was `55415b59b2b0a947a8a8792ccda275147b6dff51935a565a76356c846a6cc657`.
- `git diff --check` passed. The production diff contains exactly the eight Task 8-owned files; the sibling untracked Task 8 brief is excluded from application-source provenance.

Master Gate verdict:

- ACCEPTED for the standalone Task 8 scene runtime and synthetic protected-geometry scope.
- Live mounting, production assets, custom-layout enforcement, visual proof, hardware validation, and target-device performance qualification are not implied by this acceptance.

Deferred evidence:

- Task 9 bounded preview integration with synthetic geometry and decoded candidate assets
- Task 11 production manifest, asset corpus, and live asset binding
- Task 12 all-theme finite-layout matrix and N100 proof qualification
- Live shell crop, protected-region, Reduced Motion, Forced Colors, and contrast captures
- Physical 27-inch display, touch, wake, performance, and soak gates

## Review 13: Task 9 preview-before-apply Master Gate B

Status: accepted on 2026-08-31 at code head `dc68d18840dbad347f889d35878c4165963b0025`

- ThemePicker is the sole appearance editor and owns one exact three-field draft for visual theme, color scheme, and motion level. Gallery, Prism, Neon Forge, and all eleven catalog entries use the same semantic controls across the three approved collections.
- Preview uses a bounded synthetic fixture only. It accepts no snapshot, provider content, account data, filenames, URLs, photo metadata, or cached Home content.
- Theme packages resolve through an exact build-owned local map, validate dimensions and the 64 MB candidate plus 128 MB combined decoded-residency limits, and enforce the exact 1,200 ms deadline with stale-generation release.
- Decode readiness requires exactly one retained paintable surface per asset. The crossfade mounts the retained `HTMLImageElement` by identity or paints the retained `ImageBitmap` with `drawImage`, without a URL reload or second decode.
- The persisted current package is retained before candidate admission. A failed current package blocks switching and exposes Retry. The first candidate load includes current decoded residency, and the first normal transition renders both retained current and candidate surfaces.
- App owns candidate, pending, current, and retiring handles. Normal transition duration is bounded to 220 ms, old surfaces retire on the first committed frame with a 2,000 ms watchdog, and teardown releases every ownership state.
- Snapshot broadcasts cannot repaint appearance before the reviewed commit in either qualification or legacy profiles. Persistence failure retains the current paint and decoded candidate for Retry without reloading.
- Route, provider, lock, suspend, renderer-loss, concealment, late-snapshot, teardown, and non-default persisted-theme interleavings cancel or finalize safely without abandoned work or a compensating settings patch.
- Reduced Motion, Still, Safe Mode, and concealed completion use direct cuts. Cancel sends no patch, releases the candidate, resets from the latest persisted snapshot, and restores focus without an unowned timer.
- Independent specification and security reviews returned READY after all findings were closed. The independent master review returned ACCEPTED with no Critical, Important, or Minor findings.
- Fresh controller verification passed the 4-file, 81-test focused gate and the full 62-file, 529-test `npm run check`, including lint, typecheck, deterministic helper and audio validation, and the legacy production build. The reproducible bundle SHA-256 is `021a3bf73e0df2c064d3fc75443615930c0672817025948ae723cb02ac70d5e3`.
- The complete Task 9 diff contains only the nine authorized renderer files. No shared, main, preload, IPC, production manifest, asset corpus, or package boundary expanded. `git diff --check` passed; the sibling Task 9 brief remains excluded from application-source provenance.

Master Gate B verdict:

- ACCEPTED for the automated Task 9 scope.
- No browser, GPU, physical-device, manual accessibility, or target-hardware visual acceptance is implied.

Deferred evidence:

- Browser and GPU-backed crossfade smoothness with production Task 11 assets
- Physical 27-inch touchscreen appearance, interaction, scaling, and motion review
- Reduced Motion, Forced Colors, keyboard, Narrator, and touch-keyboard manual qualification
- N100 decode, memory, compositor, latency, and soak measurements

## Review 14: Task 10 phone-like Arrange Home Master Gate B

Status: accepted on 2026-08-31 at code head `c16bc825beeacd4224e836be26fe12ed3b5e24fe`

- Home arrangement uses one strict, theme-independent `HomeLayoutV1` authority for the fixed four-column by twelve-row grid, module registry, legal spans, zones, visibility, validation, migration, and canonical recovery.
- The main-process `HomeLayoutStore` serializes read, preview, commit, undo, reset, and migration operations. Commits use compare-and-swap layout versions, verified atomic writes, deterministic backup selection, and fail closed to Safe Home on an unreadable primary or backup path.
- The shell preload exposes exactly five narrow Home-layout methods. Main-process sender authorization runs before parsing, all request and response envelopes are strict, and dock and audio preload surfaces remain unchanged.
- Arrange Home starts from a fresh authoritative read. Draft changes remain renderer-local until one guarded Done, Cancel commits nothing, write failure retains the exact draft for Retry, and stale-version results show the authoritative Home while preserving the conflicting draft for explicit reconciliation.
- Pointer drag, four directional controls, explicit existing-card destinations, resize, remove, reset, and explicit Add destinations use the same deterministic layout engine. Selected cards move as whole compositor targets; only the visible Arrange handle disables touch panning.
- Route, provider concealment, lock, suspend, unlock, snapshot concealment, renderer teardown, display identity, display layout revision, DPI, and work-area changes invalidate Arrange generations before late reads, previews, or commits can publish.
- Undo is driven by the authoritative ten-second lease. Main-process fake-timer tests prove success at 9,999 milliseconds and expiry at 10,000 milliseconds, while the renderer removes the affordance at the deadline.
- The modal traps Tab in both directions, restores focus on exit, owns one polite atomic live region, exposes exact announcement formatters, blocks keyboard and pointer mutation while busy or reconciling, and delegates composed keyboard events so each physical command invokes exactly one handler.
- Committed Home geometry is measured into immutable row-major frames for decorative theme integration without allowing decoration to wrap, transform, resize, intercept, or become an ancestor of a functional target.
- Independent behavior and security reviews returned READY after every Important finding was corrected. The independent master review returned ACCEPTED with no remaining Critical or Important findings.
- Fresh brief-focused verification passed 28 files and 381 tests. The full `npm run check` passed lint, 67 files and 621 tests, typecheck, deterministic display and audio validation, and the legacy production build. The reproducible bundle SHA-256 is `e4c78c9223b717c730d287b92744c78d41771dd4ae04661fdce8bd56e96c3a57`.
- `git diff --check` passed with only line-ending conversion warnings. No package, runtime theme manifest, theme asset, dock, audio, provider-instrumentation, generic filesystem, or generic IPC boundary expanded. The sibling Task 10 brief remains excluded from application-source provenance.

Master Gate B verdict:

- ACCEPTED for the automated Task 10 scope.
- Browser visuals, GPU rendering, physical display behavior, Narrator, touch hardware, and target-N100 performance remain unverified and are not implied by this acceptance.

Deferred evidence:

- Task 11 production asset corpus, provenance, runtime manifest, and visual proof collection
- Task 12 proof-theme hard gate on target N100 hardware
- Browser and GPU-backed Arrange motion with production theme frames
- Physical 27-inch touchscreen scaling, manipulation, accessibility, and wake qualification

## Review 15: Task 11 production proof collection

Status: accepted on 2026-08-31 at code head `6e172cfe62392a80f85a9d32b3f2cdf75359b3a7`

- Gallery, Prism, and Neon Forge use frozen local references, a validated production manifest, optimized local assets, and the same protected interface system.
- The production proof collection contains 97 authenticated raw PNG frames across Still, Ambient, Cinematic, Reduced Motion, 100/125/150 percent display scaling, 100/200 percent text scaling, Home, Arrange Home, sparse, resized, and fixed Neon Forge transport states.
- Every retained PNG hash matches its frame record. Qualification-only capture surfaces remain excluded from the release build.
- Root visual QA, independent visual review, security review, and master review passed after foreground occlusion, large-text rail collision, and inlined-asset findings were corrected.

Task 11 visual gate verdict:

- ACCEPTED for the production asset, manifest, and visual-proof scope.
- N100 performance, physical display, touch hardware, Narrator, and GPU evidence remain deferred to Task 12.

## Review 16: Task 12 automated Hardware Gate C2 readiness

Status: automated readiness accepted on 2026-08-31 at code head `273dbf3ca19c04642f8666caab3f2420a8695df0`; physical Hardware Gate C2 remains PENDING

- The proof command owns the exact 3-theme by 5-layout by 3-display-scale by 2-text-scale matrix, for 90 authenticated frames. The exact finite-layout and privacy suite passes 20 tests with evidence SHA-256 `41637138b24118e28246d514dfffda3d98fed3d741b0c3239a77cf8570ca6add`.
- Real Microsoft Edge verification proves that 150 percent scaling captures a retained 1440 by 2561 raw frame from the shared 960 by 1707 logical viewport, then removes exactly one bottom row to produce 1440 by 2560 without resizing or resampling. Raw and normalized dimensions and SHA-256 hashes remain distinct and bound through the proof manifest and review.
- Qualification-bundle verification performs exact source-identity checks, two complete content passes, final identity and metadata comparison, exact closure rescans, and final manifest identity and byte revalidation. Replacement and in-place rewrite races fail closed.
- Proof capture uses the hardened verifier before capture, after every capture, and immediately before canonical publication. Bundle or source drift prevents comparison composition and canonical publication.
- Review, touch, and wake evidence writers use exclusive or atomic non-overwriting publication, literal path boundaries, reparse-point rejection, and identity-limited cleanup. Hardware templates remain explicitly PENDING and contain no fabricated measurements.
- The operator runbook pins official Windows ADK acquisition and Intel PresentMon 2.4.1, corrects scale and report-validator arguments, preserves the foreground touch collector, and orders the 100-cycle wake trial before exact aggregate export.
- Independent touch, proof, verifier, gate-safety, and final master reviews returned READY after all Task 12 source blockers were closed.
- Fresh changed-area verification passed 12 files and 164 tests. Lint, typecheck, JavaScript and PowerShell syntax checks, and `git diff --check` passed. The preceding full repository run passed 124 files and 1,330 tests before the final verifier and proof-binding remediations, whose complete affected scope is included in the 164-test gate.
- Fresh committed-head builds passed with common source identity and distinct profiles. The qualification bundle SHA-256 is `dfcd3f6c6dd3999b37b5289bbf8633dd0ec11b736630beb009deeb6b01053258`; its manifest SHA-256 is `7180e4c5d8bca60514e8e38b19b13a0e2f19fa249c6066a4e4d8ee113b4abdc5`. The release bundle SHA-256 is `c959daa36aec6e83fdc213edc43f1d4a1f457f0c03a2a68cf499493e490bf5f6`, and release isolation passed across 41 build files.

Automated readiness verdict:

- ACCEPTED for the Task 12 source, qualification harness, evidence contract, and operator handoff.
- This is not a Hardware Gate C2 PASS. The canonical physical evidence remains incomplete: `docs/hardware/proof-touch-qualification.json`, `docs/hardware/proof-wake-qualification.md`, `docs/hardware/proof-accessibility.md`, `docs/theme-art/reviews/proof-matrix/comparison.png`, `docs/theme-art/reviews/proof-matrix/review.md`, `docs/performance/reviews/proof-hard-gate.json`, and the Gallery, Prism, and Neon Forge performance reports.
- The mounted N100 at native 1440 by 2560 portrait resolution, Windows Performance Toolkit, PresentMon 2.4.1, nine benchmark runs, two- and four-hour soaks, five adult testers, 100 palm contacts, 100 distinct wake contacts, and manual accessibility trials are still required.
- Task 13 remains closed until a separate master review records `PASS` for physical Hardware Gate C2.

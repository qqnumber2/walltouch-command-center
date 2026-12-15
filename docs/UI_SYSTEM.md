# WallTouch UI System

Status: implementation direction approved by the master agent

## Design intent

WallTouch adapts the user's Techno Tactical language into a household appliance. It keeps near-black navy structure, crisp cyan keylines, restrained lime signals, strong condensed headings, explicit grouping, and fast scan paths. It does not copy game terminology, sprite decoration, tiny data tables, all-caps body copy, or angular cuts on every surface.

The interface should feel precise and intentional, not like a generic smart-home grid and not like a Pokemon theme.

## Reference geometry

The reference display is 2560 by 1440 physical pixels. Runtime layout is per-monitor DPI aware and responsive.

- Outer safe area: 64 pixels on the sides, 48 pixels on top and bottom
- Header: 112 physical pixels high
- Bottom dock: 112 physical pixels high
- Minimum primary target: 72 by 72 physical pixels
- Preferred control height: 88 to 112 physical pixels
- Minimum target separation: 12 physical pixels
- Card radius: 16 physical pixels
- Card padding: 32 physical pixels
- Card border: 2 physical pixels

At 125 or 150 percent Windows scaling, implementation converts these requirements to logical pixels and verifies the resulting physical bounds. No target may become smaller than 72 physical pixels.

## Home hierarchy

Home is intentionally asymmetric because different information has different value.

The large **Today** region combines calendar and synchronized to-do state. Ambient mode shows only counts and neutral availability. Owner mode may show the next few items after the OS-backed unlock.

The **Curated Photos** region is the main visual area and uses only the folder or album selected in Settings. The **News** region shows three current headlines with source and timestamp. A lower launch row contains Robinhood, Recipes, ChatGPT, and Pokemon. Robinhood never shows a balance, position, chart, alert, or trend on Home.

Each card contains one primary state or action, no more than three content rows, and an explicit ready, locked, setup-required, offline, stale, loading, or error label. Connection and privacy states use an icon plus text, never color alone.

## Bottom dock

The bottom dock is launcher-owned and remains available above local modules, isolated provider windows, and external Edge app windows. Home is the centered, lime-accented primary escape target. Frequently used modules surround it. Robinhood sits at the far right to reduce accidental taps.

One dock tap switches apps. One Home tap hides private content before painting Home. Navigation never depends on swipe, long press, double tap, hover, edge gestures, or a tiny close control. A Back action may exist within first-party pages, but Home is always available.

## Color tokens

### Day

- `canvas`: `#eef3f4`
- `surface`: `#ffffff`
- `surface-subtle`: `#dde9ec`
- `text`: `#0a1c24`
- `text-muted`: `#526a74`
- `line`: `#9fb8c0`
- `line-strong`: `#0b7e8a`
- `cyan`: `#00b9c9`
- `cyan-text`: `#00636d`
- `lime`: `#96f533`
- `lime-pressed`: `#78d51b`
- `danger`: `#b42318`
- `warning`: `#8a5200`
- `success`: `#146c43`
- `private`: `#5b46a8`

### Night

- `canvas`: `#06151b`
- `surface`: `#0c252f`
- `surface-subtle`: `#133641`
- `text`: `#f5fafb`
- `text-muted`: `#a0b7c0`
- `line`: `#315461`
- `cyan`: `#3bd5e4`
- `lime`: `#a7fa4a`
- `danger`: `#ff8a80`
- `warning`: `#ffc36a`
- `success`: `#6bd69a`
- `private`: `#b4a5ff`

Use about 90 percent neutral, 8 percent cyan structure, and 2 percent lime focus. Module color appears only in icons and a 6-pixel rule. State color overrides module color. No red or green-only meaning. Day and night palettes must both meet WCAG 2.2 AA.

## Typography

- Display and headings: `Bahnschrift SemiCondensed`, `Bahnschrift`, system fallback
- Body and controls: `Segoe UI Variable Text`, `Segoe UI`, system fallback
- Clock: 72/76 semibold tabular at reference scale
- Page title: 46/52 bold
- Card title: 32/38 bold
- Body: 26/34
- Secondary: 22/30
- Dock and button: 24/28 semibold
- No informative text below 22 physical pixels
- Body copy uses sentence case, and paragraphs are never condensed

At 200 percent text, the UI removes summary rows rather than shrinking or clipping primary controls.

## Motion

Press feedback begins within 50 ms and completes within 90 ms. Route transitions finish within 180 ms and sheets within 220 ms. Private content is concealed immediately before a 120 ms shield transition. Ambient photos crossfade over 800 ms. Reject parallax, bounce, looping gradients, pulsing borders, and constant chart motion. Reduced Motion uses 100 ms fades or direct cuts.

## Opaque private shield

Protected content is hidden or minimized before the shield renders. The shield is opaque and launcher-owned. It never blurs a private page because blur can leak readable data. The shield explains that Windows verification is required and provides **Unlock with Windows** and **Return Home** actions. There is no custom touch PIN.

Robinhood shields after two minutes idle and on every focus loss. Calendar, tasks, and ChatGPT shield after three minutes. Five minutes of global inactivity calls Windows Lock.

## Offline and error states

Offline is a normal system state, not a modal failure. Home, Settings, Recipes, local Photos, and cached News remain usable. Cached content always shows the last successful update time. Setup-required, sign-in-required, offline, provider-unavailable, app-not-running, permission-denied, stale, and corrupt-local-data states have separate text and actions.

Loading under 300 ms has no indicator. Longer loads preserve geometry with a quiet skeleton. After eight seconds, show status and Retry. Never use a whole-screen spinner. Error screens preserve the dock and state what failed, what remains safe, and one next action. They never show raw stack traces, tokenized URLs, or provider page text.

## Cooking mode

Recipe detail provides an optional Cooking mode with large step text, Previous and Next step buttons, a wake lock while active, optional timers, and a no-sleep indicator. Controls remain usable with damp hands and require no precise swipes. Destructive edits are unavailable in Cooking mode. The first touch after dim restores brightness and performs no command. Exit restores the normal display schedule.

## Curated ambient photos

Ambient Photos reads only the selected folder or provider album. It uses Fit or carefully bounded Fill, never displays filenames by default, never shows EXIF location, and skips unsupported or corrupt files. Photos change about every 45 seconds with a slow crossfade and pause when a private provider is active. Any touch returns Home. A visible **Hide photo** action removes an image from rotation without deleting the original.

## Accessibility and touch gate

- Home is one touch from every normal state
- At least 90 percent of routine actions occur in the lower half of the display
- No hover-only information, gesture-only action, drag-only ordering, or routine top-corner control
- Visible focus ring for keyboard and Narrator operation
- On-screen keyboard does not cover the active field or primary action
- Destructive changes have confirmation or at least a ten-second Undo
- Status includes text or icon shape in addition to color
- Home and dock respond within 100 ms even when a provider is offline or hung
- Physical validation covers 100, 125, and 150 percent scaling, 200 percent text, both palettes, Reduced Motion, offline mode, and every shield transition
- Two hundred edge and corner taps produce no destructive activation

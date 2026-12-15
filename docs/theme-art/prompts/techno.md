---
promptId: prompt/techno/v1
themeId: techno
requestedLayers: [base-plate, header-surface, mechanical-rail-frame, reactor-matte, conduit-left, conduit-right, lower-bridge-transport, foreground-machinery]
targetDimensions: 1440x2560
alphaRequirement: opaque-base-with-separate-tight-alpha-mattes
cropMode: cover-focal-anchor
focalAnchor: { x: 0.5, y: 0.48 }
safeZones: top-header-168px; bottom-rail-168px; stage-inset-18px; dynamic-text-expand-12px; functional-and-focus-unions-excluded
paletteSignature: "canvas #071116; surface #0D2028; primary #4BE4FF; secondary #B9FF3F; title #D7F8FF; accent #FFB44C; inactive #6C858B"
motionPivot: "reactor fixed center pivot; conduit paths on left bridge and right tower; transport lower bridge corridor"
pathAndSweptBounds: "reactor scale 1.002 through 1.012 with declared glow; conduits traverse exactly one path; transport clears 1.2 scene widths behind protected unions"
referenceIds: [ref-neon-forge-cinematic-v1]
sourceFilenames: [cinematic-techno.png]
sourceHashes: [50054250e0b5cc818c771213f001f6b6adcc69b6f08345245c1d955c0ff6f063]
---

# Neon Forge production prompt

Create an original 1440 by 2560 portrait WallTouch Neon Forge theme package: an opaque monumental reactor-city base of deep precision metal, a static architectural header, transparent-center resizable mechanical rails, an isolated crystalline reactor matte, two conduit-pulse mattes, one distant lower-bridge transport matte, and tightly cropped foreground machinery. Use engraved circuitry, bridges, conduits, vents, and dense distant architecture to establish monumental physical scale. Functional colors remain semantic CSS roles; decoration does not encode state. Keep all movement assets behind protected interface regions and separate from the static base.

Composition reference only. Do not reproduce the baked dashboard.

Negative constraints: no text, clocks, weather, labels, controls, icons, provider branding, photos, faces, private content, logos, trademarks, characters, franchise imagery, stars, planets, orbital rings, meteors, spacecraft, generic neon grid, game HUD clutter, random particles, or flat schematic presentation.

## Per-asset ImageGen ledger

The generator-original files remain outside the repository. The staged production sources are ignored working artifacts under `artifacts/theme-production-sources/techno/`.

### Base plate

- Generator original: Private generator source retained outside the repository.
- Staged production source: `artifacts/theme-production-sources/techno/base-source.png`
- ImageGen revisedPrompt:

```text
Create a new production-quality portrait background plate for a premium 27-inch vertical wall touchscreen theme named Neon Forge. Use the attached image only as a loose mood reference for its luminous reactor energy and dark cyan/lime palette. Completely remove and do not reproduce any of its user-interface panels, cards, buttons, labels, typography, numbers, icons, status bars, navigation, or device frame.

The artwork itself should be an intense, exceptionally detailed monumental reactor city inside a vast precision-engineered chamber: deep layered blackened metal architecture, engraved circuitry, suspended bridges, conduits, vents, mechanical ribs, fine cable runs, tiny indicator lights, luminous channels, and a tall vertical crystalline power structure running through the composition. The result should feel like high-end cinematic industrial science fiction, intricate enough to function as a striking screensaver, but disciplined and professional rather than like a game HUD. Preserve a visually quieter central field with lower local contrast so translucent app cards remain readable, while keeping rich edge depth and an especially dramatic lower third. Leave a clean top header-safe band and a clean bottom navigation-safe band.

Palette: near-black #071116, deep blue-black #0D2028, electric cyan #4BE4FF, energized lime #B9FF3F, pale ice #D7F8FF, restrained amber #FFB44C, desaturated metal #6C858B. Strong depth, sharp materials, crisp controlled highlights, subtle atmospheric haze, no muddy blur.

Strict exclusions: no text, no letters, no numbers, no UI, no panels, no cards, no icons, no device bezel, no people, no stars, no planets, no orbital rings, no meteors, no spacecraft, no generic neon grid, no video-game HUD, no random particle clutter, no flat schematic. Portrait 9:16 composition intended for 1440x2560 output.
```

### Static architectural header

- Generator original: Private generator source retained outside the repository.
- Staged production source: `artifacts/theme-production-sources/techno/header-architectural-source.png`
- Exact successful prompt:

```text
Use case: stylized-concept
Asset type: WallTouch Neon Forge static architectural header surface raster
Input images: Image 1 is composition and visual-language reference only; Image 2 is the production material, palette, lighting, and monumental reactor-city anchor. Do not copy any dashboard or UI.
Primary request: Generate one original STATIC TOP HEADER LINTEL ONLY for the Neon Forge production theme. It is a wide shallow precision-metal architectural overhang behind a 1440-pixel-wide portrait header.
Subject: a single horizontal upper beam with layered deep-metal plates, engraved circuitry, narrow vents, restrained cyan edge lighting, sparse acid-lime and amber details.
Style/medium: cinematic industrial realism matching Image 2, monumental physical construction.
Composition/framing: extremely wide and shallow isolated top lintel, straight-on, full component visible, generous empty padding above and below. NO SIDE POSTS, NO VERTICAL RAILS, NO BOTTOM RAIL, NO COMPLETE RECTANGULAR FRAME, NO SCREEN OR PANEL. Quiet dark center beneath the beam for future live header content.
Lighting/mood: static and low-glare; #071116 and #0D2028 metal, restrained #4BE4FF cyan, very sparse #B9FF3F and #FFB44C.
Constraints: original artwork; no text, clocks, weather, labels, controls, icons, logos, trademarks, characters, faces, photos, private content, provider branding, UI cards, baked dashboard, transparent holes, or moving effects. No stars, planets, orbital rings, meteors, spacecraft, generic neon grid, game HUD, random particles, or flat schematic.
```

### Resizable mechanical rail frame

- Generator original: Private generator source retained outside the repository.
- Staged production source: `artifacts/theme-production-sources/techno/frame-mechanical-rails-source.png`
- Exact successful prompt:

```text
Use case: stylized-concept
Asset type: WallTouch Neon Forge resizable mechanical rail frame alpha raster correction
Input images: Image 1 is the frame design to preserve. Image 2 is composition and visual-language reference only. Image 3 is the production material, palette, and lighting anchor. Do not copy dashboard content.
Primary request: Preserve the isolated rectangular mechanical rail frame from Image 1, but REMOVE THE ENTIRE CHECKERBOARD/BACKDROP and output a genuine transparency cutout. The entire center opening and all exterior space outside the rails must be alpha 0.
Subject: modular precision-metal corner caps and straight rail segments, engraved circuitry, vents, restrained cyan luminous seams, tiny sparse acid-lime and amber fastener accents.
Style/medium: cinematic industrial realism matching Image 3, crisp production cutout, physically constructed rather than a flat schematic.
Composition/framing: straight-on complete perimeter, generous transparent padding, symmetrical cap-inset-friendly corners, consistent rail thickness, no content inside. Corners and straight spans must remain clean for nine-slice resizing across 4x3, 4x2, 2x3, 2x2, and 1x2 card spans.
Transparency: TRUE ALPHA PNG REQUIRED. Set alpha to 0 throughout the entire center opening and all exterior padding. Retain only painted rails and their soft luminous edge antialiasing. Do not draw or simulate checkerboard, black, white, gray, or colored background pixels.
Constraints: no text, clocks, weather, labels, controls, icons, logos, trademarks, characters, faces, photos, private content, provider branding, UI cards, baked dashboard, stars, planets, orbital rings, meteors, spacecraft, generic neon grid, game HUD, random particles, or flat schematic.
```

### Crystalline reactor matte

- Generator original: Private generator source retained outside the repository.
- Staged production source: `artifacts/theme-production-sources/techno/reactor-crystalline-matte-source.png`
- Exact successful prompt:

```text
Create a production VFX sprite for compositing over the referenced Neon Forge scene: one centered crystalline reactor core and compact metal containment collar, seen straight-on. Match the reference's dark engraved metal, cyan crystal light, sparse acid-lime energy, and tiny amber hardware. The object is symmetrical around the canvas center. Leave 20 percent EMPTY SPACE around it on every side for a 1.002 to 1.012 scale pulse and soft cyan fringe.
Deliver an RGBA cutout with genuine transparent empty space. Empty pixels around the object have zero opacity. The file must not contain a visible background pattern or backdrop of any kind. Preserve semitransparent antialiasing and glow only immediately around the object.
No UI, text, icons, symbols, logos, characters, stars, planets, orbital rings, meteors, spacecraft, neon grid, HUD, random particles, flat diagram, city, wall, floor, platform, or shadow plane.
```

### Left-bridge conduit pulse matte

- Generator original: Private generator source retained outside the repository.
- Staged production source: `artifacts/theme-production-sources/techno/conduit-left-pulse-matte-source.png`
- Exact successful prompt:

```text
Create one production VFX sprite for compositing over the referenced Neon Forge scene. The sprite is a single left-bridge conduit pulse: a narrow segmented cyan energy packet with small dark-metal couplers, sweeping along one shallow rising arc from lower-left to upper-right. Add a restrained acid-lime inner filament and one minute amber coupler spark. It must read as bridge-confined energy, not a vehicle. Wide horizontal composition, tight vertical crop, full curved path visible, empty travel padding at both ends.
Deliver an RGBA cutout with genuine transparent empty space. Empty pixels outside the single curved pulse and its close glow have zero opacity. Do not render a visible background pattern or backdrop.
No bridge scenery, city, wall, floor, panel, shadow plane, UI, text, icons, symbols, characters, stars, planets, orbital rings, meteors, spacecraft, neon grid, HUD, random particles, flat diagram, or extra pulses.
```

### Right-tower conduit pulse matte

- Generator original: Private generator source retained outside the repository.
- Staged production source: `artifacts/theme-production-sources/techno/conduit-right-pulse-matte-source.png`
- Exact successful prompt:

```text
Create one production VFX sprite for compositing over the referenced Neon Forge scene. The sprite is a single right-tower conduit pulse: a narrow segmented cyan energy packet climbing a steep, slightly kinked vertical tower route from lower-right toward upper-left. Include two compact dark-metal junction collars, a restrained acid-lime trailing filament, and one minute amber relay spark. It must read as tower-confined energy, not a vehicle. Tall vertical composition, tight horizontal crop, full distinct path visible, empty travel padding at both ends. Do not mirror or reuse a shallow bridge arc.
Deliver an RGBA cutout with genuine transparent empty space. Empty pixels outside the single tower pulse and its close glow have zero opacity. Do not render a visible background pattern or backdrop.
No tower scenery, city, wall, floor, panel, shadow plane, UI, text, icons, symbols, characters, stars, planets, orbital rings, meteors, spacecraft, neon grid, HUD, random particles, flat diagram, or extra pulses.
```

### Lower-bridge transport matte

- Generator original: Private generator source retained outside the repository.
- Staged production source: `artifacts/theme-production-sources/techno/transport-lower-bridge-matte-source.png`
- Exact successful prompt:

```text
Use case: stylized-concept
Asset type: Neon Forge lower-bridge transport alpha-raster correction
Input images: Image 1 is the small centered rail-clamped mechanism and wide travel layout to preserve. Image 2 is composition reference only. Image 3 is production material and lighting reference.
Primary request: Preserve Image 1's tiny central maintenance carriage, short rail, side elevation, and wide empty travel layout, but REMOVE THE COMPLETE CHECKERBOARD/WHITE BACKDROP and output a genuine transparency cutout.
Composition: small carriage and contact rail remain centered and under one sixth of canvas width, with all surrounding travel padding unchanged. No cockpit, windows, wings, fins, nose, wheels, thrusters, exhaust, or airborne silhouette.
Transparency: TRUE ALPHA PNG REQUIRED. Alpha 0 through every pixel of the surrounding travel padding and all four corners. Retain only the carriage, short rail, and their close antialiased light. Do not draw or simulate checkerboard, white, gray, black, or colored background pixels.
Constraints: no UI, text, icons, logos, people, stars, planets, orbital rings, meteors, spacecraft, aircraft, neon grid, HUD, particles, city, bridge scenery, wall, floor, shadow plane, or flat schematic.
```

### Foreground machinery matte

- Generator original: Private generator source retained outside the repository.
- Staged production source: `artifacts/theme-production-sources/techno/foreground-machinery-matte-source.png`
- Exact successful prompt:

```text
Create one production VFX foreground sprite for compositing over the referenced Neon Forge scene. Show a single asymmetrical corner cluster of heavy industrial machinery: three interlocked dark precision-metal pipe banks, one vented housing, engraved plates, compact hydraulic collars, and one cropped lower structural brace. Match the reference's deep metal, restrained cyan edge seams, sparse acid-lime conduit glow, and two tiny amber service lamps. Cinematic industrial realism, physically built, no scenery.
Composition: tightly crop around the machinery silhouette while leaving a modest transparent fringe for antialiasing. Root the mass at the bottom-left so it can sit in the scene foreground. Show the complete upper silhouette. No complete frame, no header rail, no mirrored second cluster.
Deliver an RGBA cutout with genuine transparent empty space. Empty pixels outside the machinery and close light have zero opacity. Do not render a visible background pattern or backdrop.
No UI, text, labels, icons, logos, characters, stars, planets, orbital rings, meteors, spacecraft, neon grid, HUD, random particles, city panorama, wall, floor plane, or flat diagram.
```

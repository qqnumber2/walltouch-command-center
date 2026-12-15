---
promptId: prompt/deep-space/v1
themeId: deep-space
requestedLayers: [full-frame-environment, peripheral-orbit-overlay]
targetDimensions: 1440x2560
alphaRequirement: opaque-base-with-tight-alpha-orbit-overlay
cropMode: cover-center
focalAnchor: { x: 0.5, y: 0.34 }
safeZones: top-hero-reading-zones; dark-central-live-ui-field; bottom-floating-dock-safe-area
paletteSignature: "canvas #020711; surface #061322; primary #79DFFF; secondary #B78AFF; title #EDF8FF; accent #F1C875"
motionPivot: "single peripheral orbital overlay; compositor-only translation and scale; 48-second alternate cycle"
pathAndSweptBounds: "peripheral orbit overlay translates and scales only; remains outside the protected live UI field and bottom dock safe area"
referenceIds: [ref-starfall-cinematic-v1]
sourceFilenames: [cinematic-deep-space.png]
sourceHashes: [77f2b011bb3341a453fc3014dafc08f52b0d90c034f92afb19bd236ae9fa323a]
---

# Starfall cosmic-command image provenance

The approved reference `docs/theme-art/references/approved-starfall-command-center.jpg` was used only for composition and mood guidance. Both outputs are original, text-free environment art. Generation used the built-in image tool; the selected PNGs were resized with `sharp` to 1440×2560 and converted to WebP. Project assets are stored under `src/renderer/assets/themes/deep-space/` rather than referenced from the generator cache.

Composition reference only. Do not reproduce the baked dashboard.

Negative constraints: no text, clocks, weather, labels, controls, icons, provider branding, photos, faces, private content, logos, trademarks, characters, franchise imagery, plain star field, Neon Forge recolored blue, generic galaxy wallpaper, or constant meteor shower.

## Full-frame environment

Final path: `src/renderer/assets/themes/deep-space/starfall-environment.webp`

Final SHA-256: `99a4ab230d503a8c60dd519534f101c7f0b0ca94228033a08cc094680de9473c`

Generator output: Private generator source retained outside the repository.

Generator-output SHA-256: `cb85eaf9c00698fefa584c80601ee07cb59f1fff033b126f07779c7be5037cf6`

Prompt:

> Use case: stylized-concept
> Asset type: full-frame 9:16 portrait background for a touch dashboard, 1440x2560 target
> Input image 1: composition and mood reference only; do not reproduce its dashboard or any UI
> Primary request: Create an original cinematic deep-space cosmic command environment. A colossal precision-engineered orbital megastructure arcs around a brilliant blue-white stellar core in the upper-middle of the frame, with a distant cool crescent planet and sparse stars. The lower two-thirds must retain dark, richly detailed negative space for live UI, with only subtle distant station ribs near the far edges and lower perimeter.
> Style/medium: premium realistic sci-fi environment concept art, refined spacecraft hull panels, deep atmospheric scale, physically plausible restrained bloom
> Composition/framing: portrait, symmetric-enough central command framing, luminous focal structure at x=50% y=34%, orbital arc concentrated in upper-middle and kept away from the top-left and top-right hero reading zones; central and lower content zones remain uncluttered; floating dock safe area at bottom remains dark and legible
> Lighting/mood: calm nocturnal command center, dark navy-black, ice blue and faint violet light, rare warm pin-lights
> Constraints: full-frame opaque background; environment only; no typography, no numbers, no dashboard panels, no controls, no icons, no logos, no people, no faces, no watermark; no baked UI; no large constant-effect haze; no franchise imagery; preserve generous dark negative space for translucent interface surfaces

Inspection: passed at original generator resolution and again after WebP conversion. The blue-white core and orbital machinery occupy the upper-middle; the clock/weather corners remain readable; the central and lower field stays dark; the lower rim adds scale without filling the floating-dock safe area. No text, controls, logos, people, faces, or watermark are present.

## Peripheral orbital overlay

Final path: `src/renderer/assets/themes/deep-space/starfall-orbit-overlay.webp`

Final SHA-256: `e7782a31b69257cfd6dc4cc9eb7262ddb127358206c9338c4ff13b43664b6125`

Generator output: Private generator source retained outside the repository.

Generator-output SHA-256: `f3700b04ce6f2437e45c20b7397ab8743d28690decee20ad140a67acdfbf4019`

Prompt:

> Use case: stylized-concept
> Asset type: transparent peripheral orbital overlay for a 9:16 cosmic dashboard
> Input image 1: composition and mood reference only; do not reproduce any UI
> Primary request: Isolate one elegant incomplete orbital megastructure arc and a few tiny navigation lights, seen in steep perspective, suitable for extremely slow peripheral drift over a dark deep-space background.
> Style/medium: realistic precision spacecraft engineering, slim layered alloy trusses, ice-blue and faint violet emissive channels, restrained bloom
> Composition/framing: portrait transparent canvas; the arc enters from the upper-right edge, sweeps behind the upper-middle stellar area, and exits near the right edge; keep the left half, central lower half, and bottom dock region completely empty
> Constraints: genuinely transparent background and tight clean alpha edges; one incomplete orbital structure only; no starfield fill, no nebula, no text, no numbers, no dashboard panels, no controls, no icons, no logos, no people, no watermark, no opaque rectangular background, no franchise imagery

Inspection: passed at original generator resolution and after alpha-preserving WebP conversion. The file retains four channels and transparent negative space. The isolated arc stays on the upper/right periphery, contains no baked UI, and supports a slow compositor-safe translation/scale animation. No extra moving raster layers were retained because the composition did not need them.

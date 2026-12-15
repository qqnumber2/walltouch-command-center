---
promptId: prompt/gallery-two/v1
themeId: gallery-two
requestedLayers: [base-plate, header-surface, frame, daylight-band, plant-left, plant-right]
targetDimensions: 1440x2560
alphaRequirement: opaque-base-with-separate-tight-alpha-components
cropMode: cover-focal-anchor
focalAnchor: { x: 0.5, y: 0.5 }
safeZones: top-header-168px; bottom-rail-168px; stage-inset-18px; dynamic-text-expand-12px; functional-and-focus-unions-excluded
paletteSignature: "canvas #F2EEE6; surface #FFFCF7; primary #1F5A52; secondary #8B5A36; title #173B38; accent #B9552D; inactive #5C6461"
motionPivot: "daylight band: far-wall corridor; plants: bottom-root pivots with transparent rotation padding"
pathAndSweptBounds: "daylight horizontal overscan at least 12 percent; plants rotate only plus or minus 1 degree outside protected unions"
referenceIds: [ref-gallery-cinematic-v1, ref-gallery-approved-composition-v1]
sourceFilenames: [cinematic-open-house.png, approved-gallery-home-dashboard.jpg]
sourceHashes: [81ca1921a7716868a57e08d9bcd7e233136ace6018f2a81364e97b6f6b83139e, 1d84bf60b534d02e3672290a62fdcc9ac5535b168d43065d7cdd681a565c339f]
---

# Gallery 2 production provenance

Composition reference only. Do not reproduce the baked dashboard.

Negative constraints: no text, clocks, weather, labels, controls, icons, provider branding, photos, faces, private content, logos, trademarks, characters, franchise imagery in environment artwork. Existing bounded recipe/photo fixtures retain their original documented generation constraints.

### September 10, 2026 — Gallery 2 terrace environment

This terrace is retained exclusively in Gallery 2. Original Gallery keeps its September 2 indoor environment. This record describes the terrace generation and the deliberate reuse of Gallery component artwork.

- Built-in ImageGen edit, not CLI fallback. Edit input: `docs/theme-art/references/approved-gallery-home-dashboard.jpg` (SHA-256 `1d84bf60b534d02e3672290a62fdcc9ac5535b168d43065d7cdd681a565c339f`). No personal account screenshots were sent to generation.
- Generator original: `exec-ca0205c3-3dcd-4e15-ad65-636b4c2fe7d4.png`, preserved outside the repository. Source dimensions 941 × 1672, source SHA-256 `1257a5809730e32098540047f78c989f34893ee99e60ac1ff1b5e6d6349b7e1b`.
- Runtime asset: `src/renderer/assets/themes/gallery-two/gallery-environment.webp`, 1440 × 2560, 237894 bytes, SHA-256 `abcaaa3e07ca69d0f028f43e0758cfc9f4aad9f9c712365898d0d5d94ed2f838`.
- Existing Sharp import pipeline: cover resize to the established 9:16 geometry and WebP quality 90; no added art, compositing or color edits. Output is opaque; generation is lower-resolution than the final file, so this is not native 1440px detail.
- Gallery 2 imports this asset for Today, cached glass crops, preview, and route scenery; original Gallery imports its own unchanged artwork.
- Inspection: warm exterior walls, leaf shadows, sunset planting, terrace floor; no indoor window/door frame, baked UI, people, food, or text. The scene is reconstructed, not a pixel-identical recovery of the obscured reference background.

Exact generation prompt:

~~~text
Use case: precise-object-edit. Input image 1 is the selected edit target/reference for a WallTouch wallpaper. Produce ONLY the full-bleed photographic background visible behind this interface, in a portrait 9:16 composition, ideally 1440 by 2560. Remove absolutely all UI: clocks, date, weather icon and temperature, owner badge, text, glass cards, photographs within cards, chart, navigation bar, icons, separators and their shadows. Reconstruct the hidden outdoor terrace naturally. Preserve the reference scene's exact mood, placement and composition: shaded muted taupe wall/column occupying the upper left about 44% width; golden late-day cloudy sky in the upper center; sandy textured exterior wall at the right edge with organic palm-leaf shadows; soft dark green planting at both edges and a small succulent in a stone pot on the right at about mid-height; shaded stone terrace floor in the lower half. Photorealistic high-end architectural photograph, soft warm neutral colors, restrained amber highlights, dark quiet lower foreground for future white UI text. No indoor room, no window frame, no sliding door, no furniture, no people, no food, no family photograph, no interface, no lettering or numbers anywhere, no borders or watermark. Preserve natural detail without excessively contrasty or busy foliage. This is a clean reusable background asset, NOT a screenshot or a mockup.
~~~


## Inherited component artwork

The base, header, frame, daylight, left plant, right plant, recipe fixture, and family-photo fixture are byte-identical copies of the corresponding original Gallery assets. They were not regenerated for Gallery 2. Their exact original prompts and source ledger remain in `docs/theme-art/prompts/open-house.md`; this package inherits that authorization and provenance. Gallery 2 asset IDs use `gallery-two-` and file paths use `gallery-two/`. Recipe/photo assets are generated fixtures, never account data.

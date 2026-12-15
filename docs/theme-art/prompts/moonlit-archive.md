---
promptId: prompt/moonlit-archive/v1
themeId: moonlit-archive
requestedLayers: [base-plate, celestial-library-environment-v2, retained-astrolabe-v2, retained-page-v2, retained-legacy-package]
targetDimensions: 1440x2560
alphaRequirement: opaque-illustrated-base-with-separate-tight-alpha-components
cropMode: cover-focal-anchor
focalAnchor: { x: 0.5, y: 0.5 }
safeZones: top-header-168px; bottom-rail-168px; stage-inset-18px; dynamic-text-expand-12px; functional-and-focus-unions-excluded
paletteSignature: "canvas #151027; surface #2A2047; primary #D6B2FF; secondary #EBC66F; title #FFF3FF; accent #68D8BE; inactive #9186AA"
motionPivot: "astrolabes at upper-left shelf and lower-right shelf; pages on shelf-to-shelf arcs; runes fixed at border or shelf anchors"
pathAndSweptBounds: "astrolabes rotate only; pages travel at most 120px horizontally; runes alter opacity .30 through .80 without flashing"
referenceIds: [ref-moonlit-archive-illustrated-v1]
sourceFilenames: [illustrated-fantasy.png]
sourceHashes: [b2c11e7c895063cc4ce92468547890a8884e79997ccb05fadd2040a0d99d5b26]
---

# Moonlit Archive production prompt

Create an original 1440 by 2560 portrait WallTouch Moonlit Archive package: an intricate illustrated arcane archive of carved shelves, astrolabes, constellations, runes, floating pages, and moonlit architectural framing. Use crisp resizable shelf and border frames around cards. Motion is legible and authored through turning instruments, quiet rune glow, and drifting pages, rather than the vast cloud and waterfall spectacle of Skykeep. Preserve static constellation detail and clear information zones.

For the v2 premium correction, retain three runtime assets: an opaque celestial library environment, one genuinely transparent antique brass astrolabe, and one genuinely transparent unlettered parchment page. Retire all eleven legacy assets to inactive fallback records. The retained composition has no baked header, card frame, foreground layer, or legacy recipe bindings. Native reading surfaces and bounded retained motion are authored by the renderer.

The environment uses intricate dark walnut and ink-violet shelves at the margins, aged leather books, restrained brass inlays, distant moonlit arches, lilac moonlight and warm gold lighting. Keep the upper 20% and central reading region quiet, with fine material detail at the outer edges and bottom third. No central baked astrolabe. Generate the moving astrolabe and curled page as separate true-alpha cutouts with clear transparent padding, without lettering or background scenery.

Built-in ImageGen returned the environment at 941x1672; local Sharp mechanically upscales it to the required opaque 1440x2560 runtime base plate. The astrolabe and page sources are each 1254x1254 and are downsampled to 768x768 and 512x512, respectively, preserving their generated alpha. WebP optimization uses quality 88, alpha quality 100, and effort 6. Original generated PNGs are retained under docs/theme-art/sources/moonlit-archive and byte-identical corpus copies under docs/theme-art/source-inputs/moonlit-archive-v2. The exact prompts are environment-v2-prompt.txt, astrolabe-v2-prompt.txt, and page-v2-prompt.txt alongside the original PNGs.

Composition reference only. Do not reproduce the baked dashboard.

Negative constraints: no text, clocks, weather, labels, controls, icons, provider branding, photos, faces, private content, logos, trademarks, characters, franchise imagery, recognizable franchise imagery, faux-medieval control labels, childish storybook styling, or decorative movement through protected regions.

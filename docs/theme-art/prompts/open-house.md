---
promptId: prompt/open-house/v1
themeId: open-house
requestedLayers: [base-plate, header-surface, frame, daylight-band, plant-left, plant-right]
targetDimensions: 1440x2560
alphaRequirement: opaque-base-with-separate-tight-alpha-components
cropMode: cover-focal-anchor
focalAnchor: { x: 0.5, y: 0.5 }
safeZones: top-header-168px; bottom-rail-168px; stage-inset-18px; dynamic-text-expand-12px; functional-and-focus-unions-excluded
paletteSignature: "canvas #F2EEE6; surface #FFFCF7; primary #1F5A52; secondary #8B5A36; title #173B38; accent #B9552D; inactive #5C6461"
motionPivot: "daylight band: far-wall corridor; plants: bottom-root pivots with transparent rotation padding"
pathAndSweptBounds: "daylight horizontal overscan at least 12 percent; plants rotate only plus or minus 1 degree outside protected unions"
referenceIds: [ref-gallery-cinematic-v1]
sourceFilenames: [cinematic-open-house.png]
sourceHashes: [81ca1921a7716868a57e08d9bcd7e233136ace6018f2a81364e97b6f6b83139e]
---

# Gallery production prompt

Create an original 1440 by 2560 portrait WallTouch Gallery theme package: an opaque warm architectural base in quiet ivory plaster or ceramic, muted sage depth, restrained terracotta signals, ample calm information zones, a static header material, a resizable transparent-center card frame, a tightly cropped daylight band, and separate left and right bottom-rooted plant clusters. The visual language is refined domestic architecture with high-quality material and lighting, not a scenic wallpaper. Keep every decorative element outside the declared header, rail, text, functional target, and focus safe zones. The base remains complete in Still mode.

Composition reference only. Do not reproduce the baked dashboard.

Negative constraints: no text, clocks, weather, labels, controls, icons, provider branding, photos, faces, private content, logos, trademarks, characters, franchise imagery, glass-dashboard styling, dense scenery, large botanical coverage, or ornament inside protected information regions.

## Production source generation ledger

The locked composition reference above remains reference-only authority. The entries below record the exact ImageGen prompts used for the generated source assets. Generator originals are immutable source outputs; the staging copies are byte-identical PNG copies.

| Layer | Generator-original record | Staged production-source filename |
| --- | --- | --- |
| Base plate | Private generator source retained outside the repository | `artifacts/theme-production-sources/open-house/base-source.png` |
| Header surface | Private generator source retained outside the repository | `artifacts/theme-production-sources/open-house/gallery-header-material.png` |
| Frame | Private generator source retained outside the repository | `artifacts/theme-production-sources/open-house/gallery-card-frame-transparent.png` |
| Daylight band | Private generator source retained outside the repository | `artifacts/theme-production-sources/open-house/gallery-daylight-band.png` |
| Left plant | Private generator source retained outside the repository | `artifacts/theme-production-sources/open-house/gallery-plant-left-transparent.png` |
| Right plant | Private generator source retained outside the repository | `artifacts/theme-production-sources/open-house/gallery-plant-right-transparent.png` |

### Base plate prompt

~~~text
Use case: stylized-concept
Asset type: WallTouch Gallery theme production base plate, full portrait background for a vertical 27-inch home touchscreen
Input images: Image 1 is a composition and mood reference only. Do not reproduce its baked dashboard, cards, header, dock, typography, icons, labels, or controls.
Primary request: Create original, extremely polished, clean architectural artwork for the Gallery theme. A serene open-house interior atmosphere expressed through warm ivory plaster and ceramic surfaces, soft daylight, muted sage depth, restrained terracotta accents, and subtle peripheral rooted plants. It should feel expensive, professional, calm, and appropriate in a luxury open house, while still containing rich small material details.
Style/medium: high-end cinematic architectural concept art with realistic tactile materials, subtle depth, crisp finish, no UI.
Composition/framing: exact tall 9:16 portrait composition intended to be cropped or resized to 1440 by 2560. Keep the center and all information zones visually quiet. Protect a clean top header band and a clean bottom control-rail band. Place plant and architectural detail only at the far edges and lower periphery. Include at least 12 percent horizontal visual overscan so a very slow daylight drift can occur without exposing blank edges.
Lighting/mood: soft natural daylight, quiet gallery warmth, balanced contrast, no blown highlights.
Color palette: #F2EEE6 ivory canvas, #FFFCF7 ceramic highlights, #1F5A52 deep green, #8B5A36 warm brown, #173B38 dark title green, #B9552D restrained terracotta, #5C6461 muted gray-green.
Materials/textures: fine plaster grain, ceramic, pale wood, woven natural fiber, understated foliage, clean architectural seams.
Constraints: original production artwork; no text; no clocks; no weather; no labels; no controls; no cards; no icons; no logos; no trademarks; no people; no photos; no watermark; no baked interface; no glass dashboard styling. Maintain quiet readable negative space through the central 78 percent of the frame. Structural static artwork must remain complete with no animation.
Avoid: dense scenery, large central plants, busy botanical coverage, neon, fantasy, sci-fi, dramatic vignettes, high-frequency texture behind UI, fake screens, phone frames, border or device bezel.
~~~

### Header surface prompt

~~~text
Use case: stylized-concept. Generate one standalone production art asset for the WallTouch Gallery theme, visually informed by a calm cinematic open-house interior: warm ivory plaster or ceramic, restrained terracotta, and muted sage reflected depth. Asset: an opaque, text-free static architectural header material for the top 168 physical-pixel band of a 1440x2560 portrait touchscreen. Composition: a very wide shallow horizontal architectural-material strip with subtle fine mineral grain and a faint terracotta seam kept at a far edge. It must be abstract material only, with quiet lateral continuity, no central focal object, no strong contrast, and no plant silhouette. No UI, panels, cards, controls, device mockups, text, letters, numbers, logos, icons, people, rooms, windows, furniture, or decorative objects. Output only the header material art.
~~~

### Frame prompt

~~~text
Use case: stylized-concept. Generate one standalone production PNG art asset for the WallTouch Gallery theme: a transparent-center, resizable nine-slice card frame. It must be a real transparent-background PNG with alpha, not a white, cream, or checkerboard backdrop. Design only a thin elegant warm ivory ceramic and restrained terracotta low-relief boundary, four softly rounded corners, and quiet edge detail inspired by a calm cinematic open-house interior. The large center must be completely transparent. Everything outside the frame must also be completely transparent. Leave generous clear transparent center and margins. The frame must be simple enough that corner caps and edges can be stretched across cards of varied sizes. No fill inside the card, no solid rectangle, no wallpaper, no floor, no shadow cloud, no plants. No UI, panels, controls, text, letters, numbers, logos, icons, people, rooms, windows, furniture, or decorative objects. Output only this single frame asset on true transparency.
~~~

### Daylight band prompt

~~~text
Use case: stylized-concept. Generate one standalone production PNG art asset for the WallTouch Gallery theme: a tightly cropped daylight band with guaranteed overscan. This must be a true transparent PNG. The canvas is ultra-wide. The LEFTMOST 15 percent and RIGHTMOST 15 percent of the entire canvas must be completely blank, alpha zero, with no colored pixels, haze, glow, shadow, or artifact. Put the complete soft ivory and pale-gold daylight ribbon only in the centered 70 percent. It must end well before either 15 percent margin, leaving at least 12 percent fully transparent horizontal overscan on both sides. Also leave transparent space above and below. The centered ribbon is a restrained soft open-house daylight wash, no hard beam, no scene, no chromatic aberration, no red or green edge fringe, no lens flare, dots, sparkles, or noise. No background, room, window, furniture, plants, panel, card, floor, wall, object, UI, controls, text, letters, numbers, logos, icons, or people. Output only this one alpha-transparent daylight band.
~~~

### Left plant prompt

~~~text
Use case: stylized-concept. Generate one standalone production PNG art asset for the WallTouch Gallery theme: the LEFT bottom-rooted plant cluster only. It must be a real transparent-background PNG with alpha, not a white, cream, or checkerboard backdrop. Composition: a refined domestic architectural planting cluster of muted sage-green leaves and warm natural stems, rooted firmly along the bottom-left edge. Keep the subject compact and peripheral, with a quiet open-house interior material feel. Include generous transparent padding above, to the right, and around outer leaves so the entire cluster can rotate plus or minus 1 degree around its bottom root without clipping. Keep the root contact at the lower-left, but no pot, no furniture, no floor, no room, no wall, no window, and no full background. Do not cover a central information zone. No UI, controls, text, letters, numbers, logos, icons, people, flowers, fruit, butterflies, animals, or decorative objects. Output only this one transparent left plant-cluster asset.
~~~

### Right plant prompt

~~~text
Use case: stylized-concept. Generate one standalone production PNG art asset for the WallTouch Gallery theme: a clean RIGHT bottom-rooted plant cutout. This is a strict alpha-matte asset: every pixel outside the leaves and stems must have alpha exactly zero. Do not add fog, glow, shadows, color wash, vignette, gradient, floor, room, wall, window, backdrop, silhouette field, or any environmental background. Place only a compact refined muted-sage leaf and warm-stem cluster rooted at the extreme bottom-right. Preserve generous fully transparent padding above, left, and around every outer leaf, sufficient for plus or minus 1 degree rotation around its bottom root. Do not crop leaf tips or root contact. No pot, furniture, flowers, fruit, animals, objects, UI, panels, controls, text, letters, numbers, logos, icons, or people. Output only the clean transparent right plant cluster on a zero-alpha exterior.
~~~

## Gallery authored-v2 runtime photographic assets

Generated 2026-09-02 with the built-in ImageGen tool. The approved reference at `docs/theme-art/references/approved-gallery-home-dashboard.jpg` was supplied as a composition, lighting, and mood reference only. Each selected PNG was inspected at original resolution, then converted with the repository's Sharp 0.34.5 dependency to WebP quality 88. No generated interface text or controls are present.

| Asset | Generator original | Source SHA-256 | Final runtime file | Final dimensions | Final SHA-256 |
| --- | --- | --- | --- | --- | --- |
| Full-frame environment | Private generator source retained outside the repository | `a77e428dca6d3918b39be42392973e32eb95c66dd045cfa502a8fd5b24f023a4` | `src/renderer/assets/themes/open-house/gallery-environment.webp` | 1440x2560 | `a7b8289905ceea5cf1fad406144b521637a1e8d230b0bad878a62117266b7d95` |
| Recipe fixture | Private generator source retained outside the repository | `480be0d8c0dc066ca0d1894b3f0af9201fc2e8975762ae1209d80738d1017ef8` | `src/renderer/assets/themes/open-house/recipe.webp` | 1200x800 | `8f654e26f42c6b52e2764f29e46e6c74a7c85f0f39e78fc2ffa91fe1fd4f0f3a` |
| Family-photo fixture | Private generator source retained outside the repository | `98a1f5cab0058c7f069d5cba7b01a7530ae8dfefb957ded3ffaadb139515a69b` | `src/renderer/assets/themes/open-house/family-photo.webp` | 1200x800 | `b398557e1c3c93da73a949796388741d6aaf8a646b608fbd3da3faa8392c5b47` |

### Full-frame environment prompt

~~~text
Use case: photorealistic-natural
Asset type: full-frame WallTouch Gallery theme environment background for a portrait 9:16 home dashboard
Input images: Image 1 is a composition, lighting, and mood reference only; ignore and do not reproduce its dashboard UI, cards, typography, icons, dock, or controls.
Primary request: create an original warm luxury living environment at golden hour, viewed toward a tall window with a soft sunset sky and a calm furnished interior.
Scene/backdrop: understated contemporary living room with warm plaster, dark wood, a low console, one compact potted plant at the far right edge, and blurred outdoor foliage beyond glass.
Style/medium: photorealistic high-end architectural interior photography, natural material texture, restrained cinematic polish.
Composition/framing: exact portrait 9:16 full-frame scene; useful quiet negative space across the central 72 percent and upper quarter for live UI; subtle environmental interest only at peripheral edges; horizon and brightest sunset glow in the upper third; enough visible photographic detail to remain legible through translucent overlays.
Lighting/mood: warm amber late-afternoon sunlight, soft shadows, calm domestic atmosphere, balanced exposure, no blown highlights.
Color palette: warm amber, smoke brown, muted sage, charcoal, soft cream.
Materials/textures: fine plaster grain, real wood, linen upholstery, glass reflections, natural foliage.
Constraints: background image only; no people; no portraits; no food; no text; no letters; no numbers; no clocks; no weather symbols; no cards; no panels; no icons; no dock; no controls; no interface; no device frame; no logos; no trademarks; no watermark.
Avoid: generic UI mockup, baked interface, strong central furniture, dense decor, busy patterns, large plants covering information zones, fantasy styling, excessive blur.
~~~

Inspection: clean portrait environment with the brightest sunset interest in the upper third; central glazing remains quiet and readable; bed edge, rug, console, and compact plant stay peripheral; no text, controls, people, or baked dashboard chrome.

### Recipe fixture prompt

~~~text
Use case: photorealistic-natural
Asset type: bounded recipe fixture art for a warm photographic-glass home dashboard card
Input images: Image 1 is a composition, lighting, and mood reference only; do not reproduce its dashboard UI, typography, icons, glass card, or controls.
Primary request: create an original appetizing plated weeknight lemon-herb chicken with roasted asparagus as a compact recipe photograph.
Scene/backdrop: shallow warm stone tabletop with only the plate and a restrained linen edge.
Subject: sliced golden chicken breast, lemon, fresh herbs, and roasted asparagus on a simple matte ceramic plate.
Style/medium: photorealistic editorial food photography, natural food texture, premium but attainable home cooking.
Composition/framing: horizontal 3:2 crop, entire plate readable, low three-quarter camera angle, generous crop safety around the food, bounded card-ready image.
Lighting/mood: soft warm window light from the upper left, calm dinner-hour atmosphere, realistic shadows.
Color palette: golden brown, lemon yellow, asparagus green, warm cream, muted stone.
Constraints: photo only; no people; no hands; no menu; no text; no letters; no numbers; no labels; no icons; no buttons; no cards; no interface; no logos; no trademarks; no watermark.
Avoid: floating ingredients, excessive garnish, restaurant branding, surreal food, hard flash, duplicate plates, busy table styling.
~~~

Inspection: one ceramic plate fills a safe horizontal crop with intact edges; chicken, lemon, and asparagus are materially credible and remain clear at card scale; no text, hands, branding, or interface elements.

### Family-photo fixture prompt

~~~text
Use case: photorealistic-natural
Asset type: bounded family-photo fixture art for a warm photographic-glass home dashboard card
Input images: Image 1 is a composition, lighting, and mood reference only; do not reproduce its dashboard UI, typography, icons, glass card, or controls.
Primary request: create an original candid family memory of two adults and two children walking together along a quiet beach at sunset, photographed from behind so no face is identifiable.
Scene/backdrop: calm shoreline, gentle reflected amber light on wet sand, subtle horizon and small waves.
Subject: four naturally posed family members seen from behind, walking at an easy pace near the water; authentic proportions and relaxed spacing.
Style/medium: photorealistic candid family photography, real fabric and skin texture, subtle natural grain, emotionally warm without staged polish.
Composition/framing: horizontal 3:2 crop, family in the middle distance with generous crop safety on all sides, bounded card-ready image, clear silhouettes at thumbnail size.
Lighting/mood: golden-hour backlight, warm and nostalgic, soft realistic contrast.
Color palette: amber, muted blue-gray, sand, warm neutrals.
Constraints: photo only; exactly four people; no visible or identifiable faces; no text; no letters; no numbers; no captions; no icons; no buttons; no cards; no interface; no logos; no trademarks; no watermark.
Avoid: posed portrait, camera-facing people, extra limbs, duplicate people, crowded beach, dramatic fashion, surreal reflections, fake frames, instant-photo borders.
~~~

Inspection: exactly four back-facing family figures are fully readable with natural silhouettes and crop safety; no identifiable faces, extra people, text, border, branding, or interface chrome.

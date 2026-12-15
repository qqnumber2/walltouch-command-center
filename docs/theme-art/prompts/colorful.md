---
promptId: prompt/colorful/v1
themeId: colorful
requestedLayers: [base-plate, header-surface, frame, edge-form-violet, edge-form-coral, edge-form-teal, edge-form-warm, ribbon-matte]
targetDimensions: 1440x2560
alphaRequirement: opaque-base-with-separate-tight-alpha-edge-components
cropMode: cover-focal-anchor
focalAnchor: { x: 0.5, y: 0.5 }
safeZones: top-header-168px; bottom-rail-168px; stage-inset-18px; dynamic-text-expand-12px; functional-and-focus-unions-excluded
paletteSignature: "canvas #FFF1E8; surface #FFFEFC; primary #6941C6; secondary #00766F; title #3A225F; accent #B83261; inactive #665E70"
motionPivot: "four edge anchors; ribbon background-only corridor"
pathAndSweptBounds: "forms remain within plus or minus 28px horizontal and plus or minus 45px vertical, scale .88 through 1.08; ribbon translates plus or minus 16 percent scene width"
referenceIds: [ref-prism-cinematic-v1]
sourceFilenames: [cinematic-colorful.png]
sourceHashes: [239844d9c8c5e3338da90caba730ac31fe69aec501c2f93df91d2a4a77691004]
---

# Prism production prompt

Create an original 1440 by 2560 portrait WallTouch Prism theme package: an opaque clean editorial base, static header surface, thin resizable transparent-center frame, exactly four independently anchored edge forms in violet, coral, teal, and one warm support hue, and one bounded ribbon matte. The result is a calm graphic anchor theme with precision, clean material, and quiet central information zones. Keep the four forms peripheral and separately cut for their declared anchors; keep the ribbon in its background-only corridor.

Composition reference only. Do not reproduce the baked dashboard.

Negative constraints: no text, clocks, weather, labels, controls, icons, provider branding, photos, faces, private content, logos, trademarks, characters, franchise imagery, rainbow wallpaper, confetti, neon glow, noisy gradients, central shapes behind information, or cinematic environmental depth.

## Production source generation ledger

The locked composition reference above remains reference-only authority. The entries below record the exact ImageGen prompts used for the generated source assets. Generator originals are immutable source outputs; the staging copies are byte-identical PNG copies.

| Layer | Generator-original record | Staged production-source filename |
| --- | --- | --- |
| Base plate | Private generator source retained outside the repository | `artifacts/theme-production-sources/colorful/base-source.png` |
| Header surface | Private generator source retained outside the repository | `artifacts/theme-production-sources/colorful/prism-header-material.png` |
| Frame | Private generator source retained outside the repository | `artifacts/theme-production-sources/colorful/prism-card-frame-transparent.png` |
| Violet edge form | Private generator source retained outside the repository | `artifacts/theme-production-sources/colorful/prism-edge-form-violet.png` |
| Coral edge form | Private generator source retained outside the repository | `artifacts/theme-production-sources/colorful/prism-edge-form-coral.png` |
| Teal edge form | Private generator source retained outside the repository | `artifacts/theme-production-sources/colorful/prism-edge-form-teal.png` |
| Warm edge form | Private generator source retained outside the repository | `artifacts/theme-production-sources/colorful/prism-edge-form-warm.png` |
| Ribbon matte | Private generator source retained outside the repository | `artifacts/theme-production-sources/colorful/prism-ribbon-matte.png` |

### Base plate prompt

~~~text
Use case: stylized-concept
Asset type: WallTouch Prism theme production base plate, full portrait background for a vertical 27-inch home touchscreen
Input images: Image 1 is a composition and color reference only. Do not reproduce its baked dashboard, cards, header, dock, typography, icons, labels, controls, or phone frame.
Primary request: Create original, sophisticated, playful editorial artwork for the Prism theme. A warm cream gallery field with exactly four large, sculptural, edge-anchored color forms in violet, coral, teal, and a warm apricot support hue, plus one elegant bounded ribbon that suggests motion without crossing information zones. It should feel joyful and premium, information-dense UI friendly, and more like a designed art print than a generic gradient.
Style/medium: high-end editorial 3D paper-and-resin composition, tactile matte surfaces, crisp elegant edges, refined spatial depth, no UI.
Composition/framing: exact tall 9:16 portrait composition intended to be cropped or resized to 1440 by 2560. Keep the central 74 percent and the top and bottom control bands visually quiet. Anchor all four major forms at different outer edges so they can subtly orbit without covering content. Keep the ribbon in a background-only peripheral corridor with generous negative space for cards.
Lighting/mood: bright soft studio illumination, cheerful but disciplined, clean readable contrast.
Color palette: #FFF1E8 warm cream, #FFFEFC clean surface, #6941C6 violet, #00766F teal, #3A225F deep plum, #B83261 coral-magenta, #665E70 muted gray-purple, plus a restrained apricot support hue.
Materials/textures: matte folded paper, frosted resin, subtle linen grain, soft sculptural shadows, precise craftsmanship.
Constraints: exactly four major edge-anchored forms; one bounded ribbon; original production artwork; no text; no clocks; no weather; no labels; no controls; no cards; no icons; no logos; no trademarks; no people; no photos; no watermark; no baked interface; no fake screen. Static composition must remain complete without animation.
Avoid: rainbow wallpaper, confetti, neon glow, noisy gradients, central shapes behind information, cinematic environment, deep landscape, glass dashboard, busy texture, cartoon stickers, blobs covering the center, device bezel.
~~~

### Header surface prompt

~~~text
Use case: stylized-concept. Asset type: WallTouch Prism static editorial header material. Generate one opaque, text-free, ultra-wide shallow header strip inspired only by bright clean editorial color and playful precision. Scene/backdrop: warm off-white paper-like material with a single restrained lavender-violet hairline or soft geometric edge accent kept far from the center. Style/medium: refined flat editorial print material, quiet and precise, no environmental depth. Composition/framing: calm lateral continuity for the top 168 physical-pixel header band of a 1440x2560 portrait interface, no focal object and no central interference. Constraints: no UI, cards, controls, icons, text, letters, numbers, logos, people, photos, confetti, rainbow, neon, noisy gradient, shadow cloud, wallpaper scene, or dark device frame. Output only the opaque header material.
~~~

### Frame prompt

~~~text
Use case: stylized-concept. Asset type: WallTouch Prism thin resizable transparent-center card frame. Generate one true-alpha PNG, with only a thin precise lilac-violet editorial line frame and softly rounded corners. The entire center must be fully transparent. Everything outside the frame must be fully transparent. Keep the edge treatment minimal, even, and suitable for nine-slice resizing across different card spans. No fill, paper backing, shadow, depth, gradient, glow, objects, or ornament. No UI, cards, controls, text, letters, numbers, icons, logos, people, photos, confetti, rainbow, neon, or background. Output only one transparent frame asset.
~~~

### Violet edge-form prompt

~~~text
Use case: stylized-concept. Asset type: one independent WallTouch Prism violet edge-form matte. Generate exactly one compact abstract editorial shape in muted violet (#6941C6 family), on a genuine transparent PNG. The shape must be isolated, flat and clean, with no other colored forms. Leave a fully transparent padding buffer at least 10 percent of canvas width on left and right and 12 percent of canvas height above and below, sufficient for horizontal plus or minus 28 physical px, vertical plus or minus 45 physical px, and scale .88 through 1.08 without clipping. No central composition, no UI, text, icons, logos, people, photos, confetti, rainbow, neon, noisy gradient, glow, shadow, background, or objects. Output only this single transparent violet form.
~~~

### Coral edge-form prompt

~~~text
Use case: stylized-concept. Asset type: one independent WallTouch Prism coral edge-form matte. Generate exactly one compact abstract editorial shape in muted coral (#B83261 family), on a genuine transparent PNG. The shape must be isolated, flat and clean, with no other colored forms. Leave a fully transparent padding buffer at least 10 percent of canvas width on left and right and 12 percent of canvas height above and below, sufficient for horizontal plus or minus 28 physical px, vertical plus or minus 45 physical px, and scale .88 through 1.08 without clipping. No central composition, no UI, text, icons, logos, people, photos, confetti, rainbow, neon, noisy gradient, glow, shadow, background, or objects. Output only this single transparent coral form.
~~~

### Teal edge-form prompt

~~~text
Use case: stylized-concept. Asset type: one independent WallTouch Prism teal edge-form matte. Generate exactly one compact abstract editorial shape in calm teal (#00766F family), on a genuine transparent PNG. The shape must be isolated, flat and clean, with no other colored forms. Leave a fully transparent padding buffer at least 10 percent of canvas width on left and right and 12 percent of canvas height above and below, sufficient for horizontal plus or minus 28 physical px, vertical plus or minus 45 physical px, and scale .88 through 1.08 without clipping. No central composition, no UI, text, icons, logos, people, photos, confetti, rainbow, neon, noisy gradient, glow, shadow, background, or objects. Output only this single transparent teal form.
~~~

### Warm edge-form prompt

~~~text
Use case: stylized-concept. Asset type: one independent WallTouch Prism warm apricot-gold edge-form matte. Generate exactly one compact abstract editorial shape in muted warm apricot and gold (#E5A04B family), on a genuine transparent PNG. The shape must be isolated, flat and clean, with no other colored forms. Leave a fully transparent padding buffer at least 10 percent of canvas width on left and right and 12 percent of canvas height above and below, sufficient for horizontal plus or minus 28 physical px, vertical plus or minus 45 physical px, and scale .88 through 1.08 without clipping. No central composition, no UI, text, icons, logos, people, photos, confetti, rainbow, neon, noisy gradient, glow, shadow, background, or objects. Output only this single transparent warm form.
~~~

### Ribbon matte prompt

~~~text
Use case: stylized-concept. Asset type: one WallTouch Prism bounded fine ribbon matte. Generate exactly one thin, quiet abstract editorial ribbon made from a single muted violet-to-coral-to-teal sequence only as separate flat adjacent segments, not a rainbow and not a noisy gradient. Put it on a genuine transparent PNG. Composition: a long shallow horizontal ribbon placed in the center 60 percent of a very wide canvas, with at least 20 percent fully transparent empty canvas on each side for a horizontal plus or minus 16 percent scene-width travel corridor. Leave transparent space above and below. The ribbon must be fine, calm, low-contrast, and background-only, with no glow, shadow, depth, confetti, or central interference. No UI, text, icons, logos, people, photos, or other objects. Output only this single transparent ribbon matte.
~~~

## Prism editorial-daybook environment

This composition-specific environment was generated with the built-in ImageGen tool. The approved reference at `docs/theme-art/references/approved-prism-editorial-daybook.jpg` was supplied as a composition, palette, and atmosphere reference only; it was not an edit target. The private generator source is retained outside the repository and identified by the SHA-256 record below. The project final is `src/renderer/assets/themes/colorful/daybook-environment.webp`.

### Generation prompt

~~~text
Use case: stylized-concept
Asset type: portrait background environment for a wall-mounted home daybook interface
Input images: Image 1 is a composition, color, and atmosphere reference only. Do not reproduce its dashboard, typography, modules, controls, navigation, charts, icons, photos, or layout details.
Primary request: Create one original text-free pastel sky and weather environment with a serene editorial quality. A softly glowing pale-gold sun emerges through pearly clouds in a lilac, blush, and powder-blue dawn sky, blending at the lower edge into warm cream atmospheric haze.
Style/medium: polished dreamlike editorial 3D illustration with soft volumetric cloud forms, delicate paper-airbrush texture, restrained depth, premium and calm.
Composition/framing: tall 9:16 portrait. Keep the upper-left quarter and the broad central-to-lower area quiet and low-detail for overlaid interface content. Place the main sun and cloud focal cluster toward the upper-right, with a gentle diagonal atmosphere and sparse tiny distant birds only near the sky focal area. Preserve generous negative space and continuous edge-to-edge scenery.
Lighting/mood: luminous early morning, soft diffuse light, optimistic, tranquil, airy.
Color palette: warm ivory, blush pink, pale apricot, powder blue, soft lilac and restrained golden yellow.
Materials/textures: velvety cloud volume, subtle paper grain, diffused atmospheric haze.
Constraints: background artwork only; no interface; no text; no letters; no numbers; no symbols; no clock; no weather readout; no cards; no panels; no graphs; no controls; no navigation; no icons; no logos; no watermark; no people; no device frame. Must remain readable behind translucent UI surfaces.
Avoid: hard-edged UI shapes, baked interface, busy lower half, dense detail in the center, neon, rainbow bands, confetti, photorealistic landscape, buildings, sharp black silhouettes.
~~~

### Provenance and inspection

- Generator source SHA-256: `67789c8358a29d2394bc305e232a48545b3aea380409c149fc8d485c9720f81a`
- Final WebP SHA-256: `469648b96cd468949bda4bfe507cfdd015dbcd88f1baf7677baedb58ff6f5b4b`
- Conversion: bundled Node runtime with Sharp; resized from 941 by 1672 PNG to 1440 by 2560 WebP using cover fit, quality 88, and smart chroma subsampling.
- Inspection: both the generated PNG and converted WebP were inspected at original detail. They contain no interface text, controls, logos, people, or watermark. The luminous sun and cloud focal cluster stays in the upper-right, the upper-left remains quiet for the clock, and the broad central-to-lower field remains low-detail pastel haze suitable beneath translucent reading surfaces.

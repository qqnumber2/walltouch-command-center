# Voltage scene master

- Generator: built-in imagegen, reference-image edit.
- Reference: `generated_images/exec-165bcdce-98f9-451b-92d5-8d372ce22a8a.png`
- Generated original: `generated_images/exec-49e50b6a-d5a3-4a8e-8a32-94c897359db4.png`
- Production assets: `src/renderer/assets/themes/voltage/scene-master.png` and `scene-master.webp` (WebP quality 95, effort 6; PNG master unchanged).
- Packaging optimization: WebP is 367,048 bytes, within the existing 1,572,864-byte base-plate budget; SHA-256 `b9609d5d38bc2a0d573fb2fdac26cedb3768dc7465eb5eb3b7cbca05c6d5c852`.
- Dimensions: both assets are 948 × 1659 pixels, matching the reference exactly.
- Visual QA: photoreal rainy penthouse, side foliage, city through upper windows, reflective black marble lower ledges retained. No UI panels, text, digits, weather symbols, icons, controls, rings, light trails, or album art visible.

## Exact generation prompt

Use case: precise-object-edit.
Asset type: one production environmental background plate for the WallTouch Voltage theme.
Input image 1 is the exact approved reference and the edit target. Extract its beautiful environment by removing ALL interface graphics, replacing them with continuous photoreal architecture and scene. Preserve the reference's portrait composition, camera position, towering rainy windows in the upper half, sleek dark futuristic penthouse, city skyline, cyan/blue/violet city reflections, foreground plants at the far sides, dark sofa at right, and polished near-black marble terraces and ledges throughout the lower half.
Primary request: create the clean scenery underlying this reference, in a portrait canvas with the same 948:1659 aspect ratio (4:7). Keep its dark elegant cinematic photographic realism and rich rainy nighttime detail. Window mullions toward the left, tall illuminated buildings seen through wet glass above, subtly reflective black stone ledges below. No central hero object. Plants should mostly frame the side edges. Keep broad central and left areas calm and dark for later dynamic app widgets: header y0–28%, lighting y28–52%, music y54–65%, portfolio y66–86%, bottom dock y91–98%. These percentages describe composition only: DO NOT draw panels, rectangles, tiles, borders, or placeholders there. Natural scene and subdued reflection should continue across every region.
Invariants: preserve the reference's environment, lighting, angle and noir blue/cyan/violet palette; photographic real materials and deep dimensional architecture, fine rain streaks, black marble textures, side foliage.
Remove completely: VOLTAGE logo, clock digits, all dates, weather symbols, cloud, text, labels, icons, buttons, lines/dividers, panels, translucent UI rectangles, sliders, lighting dial, every neon ring and dial, glowing cursor and curved neon light trails, lists, checkboxes, album art, music player, playback controls, bottom navigation, any display screens or readable typography. Remove the building slogan too; ordinary distant window lights are fine. The result is pure scenery with no UI and no legible text, no watermark. Do not make a UI mockup.

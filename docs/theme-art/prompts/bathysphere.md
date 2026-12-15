---
promptId: prompt/bathysphere/v1
themeId: bathysphere
requestedLayers: [base-plate, underwater-observatory-environment-v2, retained-jellyfish-v2, retained-legacy-package]
targetDimensions: 1440x2560
alphaRequirement: opaque-illustrated-base-with-separate-tight-alpha-components
cropMode: cover-focal-anchor
focalAnchor: { x: 0.5, y: 0.5 }
safeZones: top-header-168px; bottom-rail-168px; stage-inset-18px; dynamic-text-expand-12px; functional-and-focus-unions-excluded
paletteSignature: "canvas #041721; surface #0A303B; primary #59DED7; secondary #CCA45D; title #E8FFFC; accent #A38BFF; inactive #78979A"
motionPivot: "midground water plate; upper and lower porthole fish corridors; two peripheral bubble columns"
pathAndSweptBounds: "current at most 4px; fish traverse 1.2 scene widths without scale change; bubbles rise with at most 10px lateral movement"
referenceIds: [ref-bathysphere-illustrated-v1]
sourceFilenames: [illustrated-nautical.png]
sourceHashes: [a916bed6bfa610b3b99e1b48e764d21262c5d0e67b10bb60fbc646a644b9b143]
---

# Bathysphere production prompt

Create an original 1440 by 2560 portrait WallTouch Bathysphere package: a stylized illustrated submersible observatory with portholes, pressure ribs, kelp silhouettes, illustrated fish, bubbles, and layered ocean depth. Rounded porthole frames and restrained brass signal details integrate with resizable cards. Preserve clear authored illustration and visible scene objects, distinct from the cinematic trench scale of Abyssal Kingdom. Keep all fish and bubbles behind card-safe and porthole-safe regions.

For the v2 premium correction, retain two runtime surfaces: an opaque deep petrol and teal underwater observatory environment and one genuinely transparent lavender and cyan jellyfish. All twelve legacy assets remain inactive fallback records. The retained composition has no baked header, card frame, foreground layer, or legacy recipe bindings. Native reading surfaces and bounded retained jellyfish motion are authored by the renderer.

The environment uses restrained antique brass observation-window edges, layered blue-green ocean depth, soft submerged sunbeams, and finely textured sea grass and coral at the sides and lower third. Preserve broad quiet water behind the upper and middle reading regions. The environment contains no jellyfish; generate the moving jellyfish separately as a naturalistic marine illustration with translucent bell, fine trailing tentacles, and true transparent padding.

Built-in ImageGen returned the environment at 941x1672; local Sharp mechanically upscales it to the required opaque 1440x2560 runtime base plate. The jellyfish source is 1254x1254 and is downsampled to 640x640 with its generated alpha preserved. WebP optimization uses quality 88, alpha quality 100, and effort 6. Original generated PNGs are retained under docs/theme-art/sources/bathysphere and byte-identical corpus copies under docs/theme-art/source-inputs/bathysphere-v2. The exact prompts are environment-v2-prompt.txt and jellyfish-v2-prompt.txt alongside the original PNGs.

Composition reference only. Do not reproduce the baked dashboard.

Negative constraints: no text, clocks, weather, labels, controls, icons, provider branding, photos, faces, private content, logos, trademarks, characters, franchise imagery, tropical beach, aquarium-cartoon styling, cinematic abyssal observatory scale, or ornament across protected regions.

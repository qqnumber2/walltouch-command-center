---
promptId: prompt/deep-sea/v1
themeId: deep-sea
requestedLayers: [base-plate, header-surface, pressure-rib-frame, current-background, fish-a, fish-b, bubble-columns, foreground-coral]
targetDimensions: 1440x2560
alphaRequirement: opaque-base-with-separate-tight-alpha-scene-objects
cropMode: cover-focal-anchor
focalAnchor: { x: 0.5, y: 0.5 }
safeZones: top-header-168px; bottom-rail-168px; stage-inset-18px; dynamic-text-expand-12px; functional-and-focus-unions-excluded
paletteSignature: "canvas #03131D; surface #082B38; primary #4DD7D0; secondary #D2A85B; title #E2FAF7; accent #9D83FF; inactive #6E8F92"
motionPivot: "background current; two registered fish corridors; two peripheral bubble columns"
pathAndSweptBounds: "current plus or minus 6px; fish traverse 1.25 widths without scaling; bubbles rise only in peripheral columns with at most 12px lateral displacement"
referenceIds: [ref-abyssal-kingdom-cinematic-v1]
sourceFilenames: [cinematic-deep-sea.png]
sourceHashes: [d008bff0ab26264fe9d3db30a9371bfbbc1690e99ffcad2ead9f7de3e2d13687]
---

# Abyssal Kingdom production prompt

Create an original 1440 by 2560 portrait WallTouch Abyssal Kingdom package: an abyssal observatory with pressure-hull ribs, porthole geometry, bioluminescent creatures, distant trench depth, bubbles, coral, and suspended particles. Let porthole frames and pressure ribs become resizable card shells and section dividers. Brass is a small functional signal only. Preserve cinematic trench scale and keep the water current, marine silhouettes, and bubbles as separate protected-region-safe layers.

Composition reference only. Do not reproduce the baked dashboard.

Negative constraints: no text, clocks, weather, labels, controls, icons, provider branding, photos, faces, private content, logos, trademarks, characters, franchise imagery, tropical, beach, aquarium, cartoon, or dominant brass treatment.

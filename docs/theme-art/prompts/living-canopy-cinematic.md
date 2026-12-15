---
promptId: prompt/living-canopy-cinematic/v1
themeId: living-canopy-cinematic
requestedLayers: [byte-identical-canopy-environment, byte-identical-canopy-foliage, locally-rendered-muted-loop]
targetDimensions: 900x1600
alphaRequirement: opaque-video-with-original-transparent-foliage-retained
cropMode: cover-focal-anchor
focalAnchor: { x: 0.5, y: 0.5 }
safeZones: interface-remains-separate; retain-original-canopy-layout-and-interactive-targets
paletteSignature: "canvas #102018; surface #1D3A2A; primary #9ADD72; secondary #D5B76C; title #F5F8DF; accent #73CABC; inactive #8C9E86"
motionPivot: "peripheral foliage breeze; reflected water; sun shafts; illuminated pollen"
pathAndSweptBounds: "locked camera; periodic 4, 6 and 12 second motion; twelve-second seamless loop; no dashboard pixels"
referenceIds: [ref-living-canopy-illustrated-v1]
sourceFilenames: [illustrated-nature.png]
sourceHashes: [fc0572c58665e975719a7d1f2e68858752146c37825aef6a2da62f0aa9d3a187]
---

# Living Canopy Cinematic — additive motion brief

Preserve the original Living Canopy theme, settings, layout, palette and asset bytes. This separate theme reuses byte-identical copies of its v2 environment and foliage at independently owned runtime paths. The copied still artwork keeps its original ImageGen provenance; it is not newly generated artwork.

Render a detailed, quiet botanical glasshouse cinemagraph locally with GSAP/Hyperframes. Keep the architecture and camera stationary while foliage, water reflections, sun shafts and pollen move. The twelve-second 24 fps H.264 loop is muted, has no audio track, and is bundled locally. This is not Sora footage and uses no remote playback dependency. Render source and measured output facts are maintained in docs/theme-art/motion/living-canopy-cinematic.

Composition reference only. Do not reproduce the baked dashboard.

Negative constraints: no text, clocks, weather, labels, controls, icons, provider branding, photos, faces, private content, logos, trademarks, characters, franchise imagery, camera shake, global zoom, audio, or modification of any original theme asset.

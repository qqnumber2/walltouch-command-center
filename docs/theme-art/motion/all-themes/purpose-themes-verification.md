# Purpose theme cinematic verification

The three new loops use the approved text-free source plates and the existing deterministic offline GSAP/WebGL → Playwright → FFmpeg pipeline. All have a fixed camera. Runtime playback is a single local video and is opt-in through Cinematic; Still and Ambient retain the source image. No online video generation or paid service was used.

## Motion and output

| Theme | Local motion | File size | Video SHA-256 |
| --- | --- | ---: | --- |
| Voltage | Rain on upper window glass, scintillating city lights, localized blue floor reflections; furniture and marble stay fixed | 2,529,626 | `0ebc76b5ee2fff5deecba232e2b69a986173473402c9b56075144074b9f12e61` |
| Stillwater | Expanding pond rings, tiny open-water refraction, outdoor rain, narrow amber reflections; residence and stone remain fixed | 3,719,108 | `3cdca06c91abf9569324d466b54681995faa21bfad0ae162b05807840474abdd` |
| Playhouse | Soft leaf shadows move across cream and sage plaster; clock recess, lamp, sculpted edges and furniture stay fixed | 963,273 | `95840fad7d84009b6751fe52dac257e710af9b66382a6967f4d209ab0a3c733c` |

Each `src/renderer/assets/themes/<theme>/cinematic-loop-v1.mp4` is 900 × 1600, 12 seconds, 24 fps, H.264/yuv420p, with no audio. Each corresponding `render-<theme>.json` records the final video and source SHA-256. Voltage was rendered again after its owner finalized the budget-compliant WebP at source hash `b9609d5d38bc2a0d573fb2fdac26cedb3768dc7465eb5eb3b7cbca05c6d5c852`.

## Checks

- `CinematicThemeIntegration.test.tsx`: 61 passed, covering all three additions in stage and Settings, opt-in playback, returning to Still/Ambient, and content-owned video without a duplicate stage player.
- `CinematicThemeBackground.test.tsx`: 28 passed, including each new source poster and loop path.
- HyperFrames lint: zero errors or warnings. The stock CLI validation server cannot supply this existing composition's `/gsap.min.js`, `/source/<theme>`, and `?theme=` contract; its validation reports missing routes. The canonical local rendering server supplies those routes and verifies actual WebGL frames with no browser errors for all three themes. Generic layout inspection found no overflow, but the actual decoded-frame review is the visual authority for this canvas composition.
- The composition checker confirms nonzero visual motion and the exact 0/12-second phase seam. Mean seam error (0–255 RGB scale): Voltage 0.0000023, Stillwater 0.0000137, Playhouse 0.
- The decoded-video checker confirms metadata, hashes, moving frames, stationary architecture samples, and Stillwater's steady whole-frame brightness (mean change 0.022 on the 0–255 scale).
- All 159 previously existing image/video assets retain their captured pre-render hashes. Existing shader kinds 0–13 and their ID order are retained; the new effects append kinds 14–16.

## Reproduce and inspect

Render only the three new themes:

```powershell
node scripts/render-theme-cinematic-loops.mjs --theme=voltage --render
node scripts/render-theme-cinematic-loops.mjs --theme=stillwater --render
node scripts/render-theme-cinematic-loops.mjs --theme=playhouse --render
node scripts/check-purpose-theme-motion.mjs
```

Review `artifacts/purpose-themes-20260915/motion/<theme>-0s-vs-3s.png`: the left half is the actual decoded video at 0 seconds; the right half is at 3 seconds. Each comparison is 1800 × 1600. Individual decoded frames at 0, 1, 3 and 11.958 seconds are alongside the comparison. `motion-verification.json` contains exact measurements and full hashes. `preserved-assets-baseline.json` retains the original pre-render inventory, including the three in-progress plates; legacy asset comparison excludes those new theme directories and checks their final sources against render authority separately.

Visual review: fine rain and city-light changes stay in the Voltage window; visible ripple/reflection differences stay in Stillwater's pond without a global pulse; soft shadow positions shift across Playhouse plaster while all physical contours stay registered. These are background assets; live widgets, touch interactions, full-screen app captures, profile persistence and packaging are checked by the integration owner.

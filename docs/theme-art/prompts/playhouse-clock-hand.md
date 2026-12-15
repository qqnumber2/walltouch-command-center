# Playhouse clock hand

- Generator: built-in imagegen, reference-guided transparent sprite generation.
- Source: `generated_images/exec-29dbd348-a28f-4546-b999-eb5dc4ee3df9.png`
- Production asset: `src/renderer/assets/themes/playhouse/clock-hand.png`, copied unchanged.
- Dimensions: 793 × 1983 pixels.
- Alpha verified: min 0, max 255; 84.6277% fully transparent pixels.
- Visible solid bounds at alpha >= 128: x 286, y 127, width 222, height 1742.
- Near-opaque bounds at alpha >= 240: x 287, y 128, width 220, height 1741.
- Faint shadow/fringe bounds at alpha >= 1: x 25, y 121, width 729, height 1790; use solid bounds for placement rather than these low-alpha fringe pixels.
- Recommended rotation pivot: approximately x 396.5, y 1757 in the full canvas (50%, 88.6031%). This is the center of the integrated rounded ivory base, which can sit below the clock's live center cap. The top tip is near y 127, so the tip-to-pivot length is about 1630 source pixels.
- Visual QA: one slender warm ivory sculpted arm points straight upward, gently tapered to its rounded tip. No clock face, numerals, separate cap, second hand, text, or background. The soft irregular edge/shadow should be assessed at final UI scale.

## Exact prompt

Use case: product-mockup.
Asset type: a single transparent PNG clock-hand sprite for a live rotating analog clock.
Input image 1: Playhouse visual reference; use ONLY its warm cream sculpted clock-hand material and lighting. Input image 2: target matching navy/ivory clock-face material reference, not an object to reproduce.
Generate ONE isolated clock hand, pointing straight upward at 12 o'clock, centered on a narrow portrait transparent canvas approximately 160:640 aspect (1:4). The hand is a long slender gently tapered ivory arm, thickest at its softly rounded bottom base and slightly narrower at the smoothly rounded top tip, approximately 7–9% of canvas width and 85% of canvas height. It should look like the warm cream tactile handmade sculpted clock hands in the reference: rounded bevel, softly raised face, realistic fine matte ceramic/plaster surface, upper-left warm diffuse light and subtle dimensional shaded right edge.
The rotational pivot is at the rounded base near bottom center (x=50%, y=92% of canvas); the arm extends vertically upward to y=7%. Keep the entire silhouette and soft attached edge shadow inside the canvas. The live app will rotate and scale this same sprite for both hour and minute hands.
Critical constraints: genuinely transparent alpha background, not white or black and not a drawn checkerboard. Exactly ONE hand, zero numerals, zero clock face, no dial, no center cap, no separate hub/circle, no second hand, no extra objects, no text, no watermark. Do not include the references' scenery or UI. Do not draw a pointer arrow. Straight-on orthographic front view with no perspective lean. Produce the isolated ivory long hand only.


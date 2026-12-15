# Cinematic modes — preserve the existing worlds

## Style Prompt
Animate the existing approved WallTouch artwork, with a locked portrait camera and a continuous twelve-second scene. Each world keeps its identity and composition. Motion belongs to clouds, water, light, foliage and signals; rooms, architecture, mountains, pages, UI and the camera remain stable. All source images are retained byte-for-byte; these loops are additive and selected only by Cinematic mode for newly supported themes.

## Colors
Use source-image colors, not replacement grading. Gallery: warm stone #503b2b and sunlight #f4d49c. Prism: blush #f7e9ed, violet #6941c6, peach #f3c398. Neon/Signal: ink #061922, cyan #71f5ec, lime #adf266. Starfall: midnight #020711, ice #79dfff. Abyssal/Bathysphere: ocean #03292c, turquoise #6ee1ec. Skykeep: blue #0e1833, pearl #d9eaff, gold #e9ca82. Wildheart: forest #0d2718, sage #d7e9a8. Archive: ink violet #120f25, moonlight #b5a2e4, candle gold #ffd6a0.

## Typography
No text in the videos. Existing theme typography and interactive widgets remain in the application, untouched.

## Scene-specific motion
- Voltage: fine falling rain limited to the upper glass, with mullions and indoor plants excluded. Existing city lights scintillate and blue floor reflections shimmer locally; dark marble, furniture, and camera stay fixed. Source palette: blue-black #09111c, rainy blue #32648c, cyan #71d9f1, amber #eab470.
- Stillwater: expanding elliptical rain rings and tiny water refraction limited to the open pond, with fine outdoor rain and narrow amber reflection movement. The wooden residence, maple canopy, bamboo spout, lantern hardware, stone edges and camera stay fixed. No whole-scene brightness pulse. Source palette: wet forest #142322, dark wood #38281b, maple #a83218, lantern #f0be72.
- Playhouse: soft, slowly shifting projected leaf shadows across cream and sage plaster. The clock recess, sculpted wall edges, lamp, plants and foreground remain fixed. Source palette: coral #db6849, butter #edc558, navy #093e52, sage #b1be8e, cream #efe1b5.
- Solstice: clearly travelling, soft irregular leaf shadows and a window bar across the plaster, with warm drifting dust motes. Shadows travel roughly 30 pixels during the first second rather than merely changing opacity. The dial, shelves and books remain fixed. Source palette: warm plaster #e9d8ba, terracotta #a65031, olive #4b513a.
- Orbital: visible independent star drift, a travelling cyan atmospheric glow and a shooting star near the start of each twelve-second loop. Rings, Earth coastline, telescope, furniture and console boundaries remain fixed. Source palette: midnight #021729, atmospheric ice #7bcaf2, sunrise gold #f0be7a.
- Studio: visibly moving, soft irregular window-leaf shadows limited to the upper wall and lower desk edges. The blue flip-clock hardware, all paper surfaces, pins and writing remain fixed. Source palette: warm paper #efe3cf, cobalt #063f92, leaf #46601e.
- Gallery: cloud flow inside the window, gentle outdoor tree movement and warm light. Window mullions, furniture and walls stay fixed.
- Gallery 2: soft foliage and leaf-shadow movement, clouds in the opening and shifting late-afternoon illumination. Columns, floor and sun stay fixed.
- Prism: broad airy cloud movement and a restrained warm halo. The sun is masked out of displacement.
- Neon Forge: energy travelling up the central core and controlled cyan/lime circuitry illumination. Architecture stays fixed.
- Starfall: travelling light along the orbital structure, star scintillation and distant orbital particles. Planet and rings do not wobble.
- Abyssal Kingdom: slow water-column refraction, volumetric currents, small rising bubbles, luminous reactor glow. Palace structure stays fixed.
- Skykeep: edge clouds, downward luminous waterfall flow and pearl-blue illumination. Castle, moon and stone paths stay fixed.
- Wildheart: localized canopy sway, flowing waterfalls, pool ripples and mist. Temple stonework stays fixed.
- Signal Lattice: travelling circuit highlights, orbiting packets and radar glow. Instrument lines remain sharp.
- Bathysphere: surface undulation and layered caustic light through the water, slow suspended particles. Brass porthole and rocks remain fixed.
- Moonlit Archive: irregular but periodic candle glow, subtle flame movement, moonlit dust and drifting light. Books, shelves and furniture remain fixed.
- Living Canopy: reuse its existing reviewed cinematic video; Aurora Falls and Living Canopy Cinematic retain their original videos.

## What NOT to Do
- Do not replace original art, change layouts, alter existing shader kinds or alter Still/Ambient appearance. Purpose themes append new shader kinds without renumbering existing kinds.
- No blanket zoom, screen shake, global liquid distortion, flashing, cuts, audio, baked-in UI or remote playback.
- Keep motion outside reading panels optically restrained; no bright white wash over the whole screen.
- Do not claim these locally animated existing images are newly generated Sora footage.

## Authoring
One parameterized Hyperframes-format composition with a paused GSAP timeline drives a deterministic WebGL phase. Offline Playwright capture and FFmpeg encode avoid runtime shader cost. This extends the existing successful Aurora rendering workflow; the previous Hyperframes/Puppeteer browser launcher was unavailable on this Windows host. Render checks verify source hashes, actual pixel movement and the exact 0/12-second phase seam before encoding.

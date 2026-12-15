# Bundled display-font provenance

Concept clocks additionally bundle these unmodified Google Fonts files, retrieved September 15, 2026:

| Local filename | Official source | License shipped with the app | SHA-256 |
| --- | --- | --- | --- |
| `ChakraPetch-SemiBold.ttf` | [Google Fonts / Chakra Petch](https://github.com/google/fonts/blob/main/ofl/chakrapetch/ChakraPetch-SemiBold.ttf) | `src/renderer/public/font-licenses/ChakraPetch-OFL.txt` (SIL OFL 1.1; Copyright 2018 The Chakra Petch Project Authors) | `45264de3204ddbd5fb3e14a2402acd5c630d16650ae5fc221d2c52da46a6734b` |
| `BarlowCondensed-SemiBold.ttf` | [Google Fonts / Barlow Condensed](https://github.com/google/fonts/blob/main/ofl/barlowcondensed/BarlowCondensed-SemiBold.ttf) | `src/renderer/public/font-licenses/BarlowCondensed-OFL.txt` (SIL OFL 1.1; Copyright 2017 The Barlow Project Authors) | `7b619d14bc2327509a9ef32b0890f709626f7ecc9ff61191c2a4314c5499d2d9` |

Both faces register their genuine weight 600. Existing regular and extra-light registrations remain unchanged. The files are self-hosted; displaying these clocks makes no font-service requests.

Gallery additionally bundles the unmodified `BarlowCondensed-ExtraLight.ttf` from [Google Fonts](https://github.com/google/fonts/blob/main/ofl/barlowcondensed/BarlowCondensed-ExtraLight.ttf), retrieved September 10, 2026. SHA-256: `19e3c4a81dc7fcee8c38ab6be3819fcc45d3f3822f011ac7b4bd550e6502b80f`. Copyright 2017 The Barlow Project Authors. Its SIL OFL 1.1 license is shipped through `src/renderer/public/font-licenses/BarlowCondensed-OFL.txt`. This genuine weight-200 face is used only when explicitly requested; existing weight-400 themes retain their font.

The Today compositions self-host the Latin WOFF2 builds below. They were copied without modification from the official [Fontsource font-files repository](https://github.com/fontsource/font-files) at revision `a705f41795a2f4bb8ffe0cc94ed998c731927245`. Fontsource identifies Google Fonts as the source collection for each family. Every listed family is licensed under the SIL Open Font License 1.1; the repository's family-level `LICENSE` and `metadata.json` files at the pinned revision are the authoritative license records.

| Local filename | Pinned upstream path | Original project attribution | License | SHA-256 |
| --- | --- | --- | --- | --- |
| `Inter-Variable.woff2` | `fonts/variable/inter/files/inter-latin-wght-normal.woff2` | Copyright 2016 The Inter Project Authors; [rsms/inter](https://github.com/rsms/inter) | SIL OFL 1.1 | `3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62` |
| `BarlowCondensed-Regular.woff2` | `fonts/google/barlow-condensed/files/barlow-condensed-latin-400-normal.woff2` | Copyright 2017 The Barlow Project Authors; [jpt/barlow](https://github.com/jpt/barlow) | SIL OFL 1.1 | `7fff1bb22e5773f0d1a55d3093068b6dac4539e8bb3ac23fb9f0a729df2c7bb4` |
| `Manrope-Variable.woff2` | `fonts/variable/manrope/files/manrope-latin-wght-normal.woff2` | Copyright 2019 The Manrope Project Authors; [sharanda/manrope](https://github.com/sharanda/manrope) | SIL OFL 1.1 | `a30ddcd349703aff7464c34bef3fffdff405ee50c113440d7c8693c02d210972` |
| `SpaceGrotesk-Variable.woff2` | `fonts/variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2` | Copyright 2020 The Space Grotesk Project Authors; [floriankarsten/space-grotesk](https://github.com/floriankarsten/space-grotesk) | SIL OFL 1.1 | `0640890476fc1198ab4de571fb658de443c4d85b66466ec09534a8737ab1ce9d` |
| `CormorantGaramond-Variable.woff2` | `fonts/variable/cormorant-garamond/files/cormorant-garamond-latin-wght-normal.woff2` | Copyright 2015 The Cormorant Project Authors; [CatharsisFonts/Cormorant](https://github.com/CatharsisFonts/Cormorant) | SIL OFL 1.1 | `d80df8ff5aecd299a61549f9e29ab1ed0b9b05f4ea71d50fe978e07d5240b235` |

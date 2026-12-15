// Code-owned authority for additive loops. Existing theme images are never rewritten.
const sources = {
  voltage: ['voltage/scene-master.webp', 'b9609d5d38bc2a0d573fb2fdac26cedb3768dc7465eb5eb3b7cbca05c6d5c852'],
  stillwater: ['stillwater/scene-master.webp', '805b77b0a985f1ca25047b3964ccbd681db56ef57095ab05431b7ad9815d7404'],
  playhouse: ['playhouse/scene-master.webp', '2ca7ffa01e33feb9c29ce8e8ed1108210fb7241c96586e7110121226a6b616b4'],
  solstice: ['solstice/scene-master.webp', '40663c8f632cca5027a70e7a6f75ff98274bcc30ee23439d75d5ca8a0f0ce312'],
  orbital: ['orbital/scene-master.webp', '9e7d1b1f1140422889539f50cb68b646a6cc180fee6423f6a27d1e68e9794226'],
  studio: ['studio/scene-master.webp', '0112f05b91e7c96b06c2c33c22cd4c20fbca4a43390f8a0223c24fbd0859ae32'],
  'open-house': ['open-house/gallery-environment.webp', 'a7b8289905ceea5cf1fad406144b521637a1e8d230b0bad878a62117266b7d95'],
  'gallery-two': ['gallery-two/gallery-environment.webp', 'abcaaa3e07ca69d0f028f43e0758cfc9f4aad9f9c712365898d0d5d94ed2f838'],
  colorful: ['colorful/daybook-environment.webp', '469648b96cd468949bda4bfe507cfdd015dbcd88f1baf7677baedb58ff6f5b4b'],
  techno: ['techno/base.webp', '6be2e5864735bf40e10977d995b28afb7891d6faac0068ebb5aebb94c962b84d'],
  'deep-space': ['deep-space/starfall-environment.webp', '99a4ab230d503a8c60dd519534f101c7f0b0ca94228033a08cc094680de9473c'],
  'deep-sea': ['deep-sea/base.webp', '6f66f396d8f44cffa1f7bacd10e97b9c21fff75e99c53efc0c65d6de635ba5f6'],
  fantasy: ['fantasy/base.webp', '11197f9cfc03b259e9c850733aad1d4cedf41f65cdf97c208b6700fac5489f96'],
  nature: ['nature/base.webp', '7d82885b1f15cb4fa32364ba3d1d3fe34641a252d00088af8d9748b86f71a8b9'],
  'signal-lattice': ['signal-lattice/base.webp', 'fff8dbfb1645a9b99442c7a8d5d97a0e51077f1e4794f7229c70d3e5d60296bd'],
  bathysphere: ['bathysphere/environment-v2.webp', 'd8b7a7fa0f941e197dbc4f6394ef2ccc9755ed1de4b15ecd01a263e05e0d7336'],
  'moonlit-archive': ['moonlit-archive/environment-v2.webp', 'f10d006919d534b5e910bc75c8231befdae9c67f63e6bafdd7c87e7f42b3a365']
};

export const ADDITIONAL_CINEMATIC_SOURCES = Object.freeze(Object.fromEntries(
  Object.entries(sources).map(([themeId, [sourceRelativePath, sourceSha256]]) => [themeId, Object.freeze({
    sourceRelativePath, sourceSha256,
    loopPath: `${themeId}/cinematic-loop-v1.mp4`,
    renderRecordPath: `docs/theme-art/motion/all-themes/render-${themeId}.json`,
    generationMethod: themeId === 'stillwater'
      ? 'Original Stillwater artwork and built-in ImageGen koi sprites with local GSAP/WebGL/Playwright/FFmpeg render'
      : 'Existing theme artwork with local GSAP/WebGL/Playwright/FFmpeg render'
  })])
));

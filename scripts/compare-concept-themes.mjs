import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

// QA contact sheets only: unchanged approved reference at left, actual browser
// capture at right. Never consumed as theme assets or represented as app UI.
const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'artifacts/concept-themes-20260915/final-comparisons');
await mkdir(output, { recursive: true });
for (const theme of ['solstice', 'orbital', 'studio']) {
  const reference = resolve(root, `docs/theme-art/references/concepts/${theme}-approved.png`);
  const actual = resolve(root, `artifacts/concept-themes-20260915/browser/${theme}-home.png`);
  for (const file of [reference, actual]) {
    const info = await sharp(file).metadata();
    if (info.width !== 948 || info.height !== 1659) throw Error('Comparison requires matched 948×1659 images: ' + file);
  }
  await sharp({ create: { width: 1896, height: 1659, channels: 3, background: '#fff' } })
    .composite([{ input: reference, left: 0, top: 0 }, { input: actual, left: 948, top: 0 }])
    .png().toFile(resolve(output, `${theme}-comparison.png`));
}
console.log(output);

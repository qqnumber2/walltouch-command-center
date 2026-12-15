import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import sharp from 'sharp';
import { ADDITIONAL_CINEMATIC_SOURCES as sources } from './theme-cinematic-sources.mjs';

const root = resolve(import.meta.dirname, '..');
const assets = join(root, 'src/renderer/assets/themes');
const output = join(root, 'artifacts/purpose-themes-20260915/motion');
const themes = ['voltage', 'stillwater', 'playhouse'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const baselinePath = join(output, 'preserved-assets-baseline.json');
await mkdir(output, { recursive: true });

async function assetHashes(folder = assets) {
  const result = {};
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) Object.assign(result, await assetHashes(path));
    else if (/\.(png|webp|jpg|jpeg|svg|mp4)$/i.test(entry.name)) {
      const name = relative(assets, path).replaceAll('\\', '/');
      if (!themes.some(theme => name === `${theme}/cinematic-loop-v1.mp4`)) result[name] = sha(await readFile(path));
    }
  }
  return result;
}

if (process.argv.includes('--baseline')) {
  // Generated evidence only; an existing baseline must never be overwritten.
  await writeFile(baselinePath, JSON.stringify(await assetHashes(), null, 2) + '\n', { flag: 'wx' });
  console.log('Captured pre-render hashes for every existing image/video asset.');
  process.exit(0);
}

const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
const current = await assetHashes();
// The three new source plates are concurrently authored; their final hashes are
// checked against each render record below. All previously shipped art is locked.
const preserved = Object.entries(baseline).filter(([path]) => !themes.some(theme => path.startsWith(`${theme}/`)));
for (const [path, hash] of preserved) assert.equal(current[path], hash, `Preserved asset changed: ${path}`);
const composition = await readFile(join(root, 'docs/theme-art/motion/all-themes/index.html'), 'utf8');
const kinds = JSON.parse(composition.match(/const kinds=([^;]+);/)[1].replaceAll("'", '"'));
assert.deepEqual(kinds.slice(0, 14), ['open-house', 'gallery-two', 'colorful', 'techno', 'deep-space', 'deep-sea', 'fantasy', 'nature', 'signal-lattice', 'bathysphere', 'moonlit-archive', 'solstice', 'orbital', 'studio']);
const retainedMotion = composition.replaceAll('\r\n', '\n').split(' if(kind==0){')[1].split('\n }else if(kind==14){')[0].trim();
// The prior composition is an uncommitted transferred file, absent from HEAD.
// Pin the retained, verbatim kinds 0–13 block independently of appended effects.
assert.equal(sha(retainedMotion), 'ec16b5e5f47fcbc220f2cf055a065d8220447ee0c6f5960e5c36f7a1018ba879', 'Existing shader kinds must remain identical');

const ffmpeg = join(root, '.tmp/canopy-cinema-tools/node_modules/ffmpeg-static/ffmpeg.exe');
const ffprobe = join(root, '.tmp/canopy-cinema-tools/node_modules/ffprobe-static/bin/win32/x64/ffprobe.exe');
const difference = (a, b) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]); return sum / a.length; };
const mean = a => a.reduce((total, value) => total + value, 0) / a.length;
const stationary = {
  voltage: { left: 145, top: 18, width: 155, height: 270 },
  stillwater: { left: 565, top: 65, width: 245, height: 500 },
  playhouse: { left: 160, top: 180, width: 190, height: 230 }
};
const results = [];
for (const theme of themes) {
  const authority = sources[theme];
  const videoPath = join(assets, authority.loopPath);
  const record = JSON.parse(await readFile(join(root, authority.renderRecordPath), 'utf8'));
  assert.equal(record.sourceSha256, authority.sourceSha256, `${theme}: render must use the final approved source`);
  assert.equal(sha(await readFile(videoPath)), record.sha256);
  assert.equal(sha(await readFile(join(assets, authority.sourceRelativePath))), authority.sourceSha256);
  const metadata = JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', videoPath], { encoding: 'utf8', windowsHide: true }));
  assert.equal(metadata.streams.length, 1);
  const stream = metadata.streams[0];
  assert.equal(stream.codec_name, 'h264'); assert.equal(stream.width, 900); assert.equal(stream.height, 1600);
  assert.equal(stream.avg_frame_rate, '24/1'); assert.equal(Number(metadata.format.duration), 12);
  const frames = [];
  for (const [label, at] of [['0s', '0'], ['1s', '1'], ['3s', '3'], ['last', '11.958333']]) {
    const framePath = join(output, `${theme}-${label}.png`);
    execFileSync(ffmpeg, ['-y', '-v', 'error', '-ss', at, '-i', videoPath, '-frames:v', '1', framePath], { windowsHide: true });
    frames.push(framePath);
  }
  const raw = await Promise.all(frames.map(path => sharp(path).removeAlpha().raw().toBuffer()));
  const movement = difference(raw[0], raw[2]);
  assert(movement > 0.2, `${theme}: decoded video must move`);
  const crop = await Promise.all(frames.slice(0, 3).map(path => sharp(path).extract(stationary[theme]).removeAlpha().raw().toBuffer()));
  const stationaryDifference = difference(crop[0], crop[2]);
  assert(stationaryDifference < 1.2, `${theme}: stationary architecture must stay fixed, got ${stationaryDifference}`);
  const phaseEvidence = JSON.parse(await readFile(join(root, 'artifacts/all-theme-cinema/loops', theme, 'composition-check.json'), 'utf8'));
  assert(phaseEvidence.exactPhaseSeam < 0.05);
  const brightnessChange = Math.abs(mean(raw[0]) - mean(raw[2]));
  if (theme === 'stillwater') assert(brightnessChange < 1, 'Stillwater must not pulse whole-scene brightness');
  await sharp({ create: { width: 1800, height: 1600, channels: 3, background: '#102025' } })
    .composite([{ input: frames[0], left: 0, top: 0 }, { input: frames[2], left: 900, top: 0 }])
    .png().toFile(join(output, `${theme}-0s-vs-3s.png`));
  results.push({ theme, verdict: 'PASS', video: record, decodedMovement: movement, decodedOneSecondMovement: difference(raw[0], raw[1]), lastToFirstMovement: difference(raw[0], raw[3]), stationaryDifference, brightnessChange, exactPhaseSeam: phaseEvidence.exactPhaseSeam, sideBySide: `${theme}-0s-vs-3s.png` });
}
const report = { verdict: 'PASS', preservedAssetCount: preserved.length, existingShaderKindsUnchanged: true, comparisons: 'Left: decoded video at 0 seconds. Right: decoded video at 3 seconds.', results };
await writeFile(join(output, 'motion-verification.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));

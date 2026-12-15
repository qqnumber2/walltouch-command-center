import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

// Fallback capture of the same paused Hyperframes-format composition: its
// bundled Puppeteer launcher cannot start Edge on this host; Playwright can.
const root = resolve(import.meta.dirname, '..');
const project = join(root, 'docs/theme-art/motion/aurora-falls-cinematic');
const output = join(root, 'artifacts/aurora-falls/loop');
const render = process.argv.includes('--render');
assert(process.argv.slice(2).every(arg => arg === '--render'));
await mkdir(output, { recursive: true });
const files = new Map([['/', ['index.html', 'text/html']], ['/gsap.min.js', ['gsap.min.js', 'text/javascript']], ['/environment-v1.webp', ['environment-v1.webp', 'image/webp']]]);
const server = createServer(async (request, response) => {
  const item = files.get(request.url);
  if (!item) { response.writeHead(404).end(); return; }
  try { response.writeHead(200, { 'Content-Type': item[1] }).end(await readFile(join(project, item[0]))); }
  catch { response.writeHead(500).end(); }
});
server.listen(0, '127.0.0.1'); await once(server, 'listening');
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, timeout: 30000 });
const errors = [];
let encoder;
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 1600 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.waitForFunction(() => document.documentElement.dataset.artReady === 'true');
  const capture = async seconds => Buffer.from(await page.evaluate(at => {
    window.__timelines['aurora-falls'].time(at, false);
    return document.querySelector('canvas').toDataURL('image/png').split(',')[1];
  }, seconds), 'base64');
  const pixels = [];
  for (const [name, seconds] of [['start', 0], ['middle', 3], ['seam', 12]]) {
    const buffer = await capture(seconds);
    await writeFile(join(output, name + '.png'), buffer);
    pixels.push(await sharp(buffer).removeAlpha().raw().toBuffer());
  }
  const difference = (a, b) => a.reduce((sum, value, index) => sum + Math.abs(value - b[index]), 0) / a.length;
  const movement = difference(pixels[0], pixels[1]);
  const seam = difference(pixels[0], pixels[2]);
  assert(movement > 2, 'Motion must be obvious across substantial parts of the image: ' + movement);
  assert(seam < 0.05, 'Unencoded loop seam must match: ' + seam);
  assert.deepEqual(errors, []);
  const evidence = { verdict: 'PASS', meanMovement: movement, exactPhaseSeam: seam, errors };
  await writeFile(join(output, 'composition-check.json'), JSON.stringify(evidence, null, 2));
  console.log('Composition verified: ' + JSON.stringify(evidence));
  if (render) {
    const tools = join(root, '.tmp/canopy-cinema-tools/node_modules');
    const video = join(root, 'src/renderer/assets/themes/aurora-falls-cinematic/loop.mp4');
    const ffmpeg = join(tools, 'ffmpeg-static/ffmpeg.exe');
    const ffprobe = join(tools, 'ffprobe-static/bin/win32/x64/ffprobe.exe');
    encoder = spawn(ffmpeg, ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', '24', '-vcodec', 'png', '-i', 'pipe:0', '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '19', '-threads', '2', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', video], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    let encoderErrors = '';
    encoder.stderr.on('data', chunk => { encoderErrors += chunk; });
    const encoded = once(encoder, 'close');
    for (let frame = 0; frame < 288; frame += 1) {
      if (!encoder.stdin.write(await capture(frame / 24))) await once(encoder.stdin, 'drain');
      if (frame % 48 === 0) console.log('Rendered ' + frame + '/288 frames');
    }
    encoder.stdin.end();
    const [exitCode] = await encoded;
    assert.equal(exitCode, 0, encoderErrors);
    const metadata = JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', video], { encoding: 'utf8', windowsHide: true }));
    assert.equal(metadata.streams.length, 1);
    assert.equal(metadata.streams[0].codec_name, 'h264');
    assert.equal(metadata.streams[0].avg_frame_rate, '24/1');
    assert.equal(metadata.streams[0].width, 900); assert.equal(metadata.streams[0].height, 1600);
    assert.equal(Number(metadata.format.duration), 12);
    const bytes = await readFile(video);
    const sourceBytes = await readFile(join(project, 'environment-v1.webp'));
    const record = { version: 1, themeId: 'aurora-falls-cinematic', relativePath: 'aurora-falls-cinematic/loop.mp4', sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, width: 900, height: 1600, durationSeconds: 12, fps: 24, codec: 'h264', audio: false, sourceRelativePath: 'aurora-falls-cinematic/environment-v1.webp', sourceSha256: createHash('sha256').update(sourceBytes).digest('hex'), generationMethod: 'Built-in ImageGen artwork with local GSAP/WebGL/Playwright/FFmpeg render' };
    await writeFile(join(project, 'render.json'), JSON.stringify(record, null, 2) + '\n');
    console.log('Video verified: ' + JSON.stringify(record));
  }
} finally {
  if (encoder && encoder.exitCode === null) encoder.kill();
  await browser.close();
  server.closeAllConnections(); await new Promise(done => server.close(done));
}

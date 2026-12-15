import { chromium } from 'playwright-core';

// Read-only own-app diagnostics. Keep trace arguments, URLs and user content out
// of output: retain only event names/timings, process/thread IDs and GPU status.
const browser = await chromium.connectOverCDP('http://127.0.0.1:9337', { timeout: 10000 });
let tracing = false, session;
try {
  const pages = browser.contexts().flatMap(context => context.pages()).filter(page => page.url().startsWith('file:') && page.url().endsWith('/dist-release/renderer/shell.html'));
  if (pages.length !== 1) throw new Error('Expected exactly one installed WallTouch shell');
  const page = pages[0];
  session = await browser.newBrowserCDPSession();
  const { gpu } = await session.send('SystemInfo.getInfo');
  console.log(JSON.stringify({ gpu: { devices: gpu.devices.map(device => ({ name: device.deviceString, vendor: device.vendorString, driver: device.driverVersion })), features: gpu.featureStatus } }, null, 2));
  if (process.argv[2] !== 'gpu') {
    const start = await page.evaluate(() => ({ focused: document.hasFocus(), theme: document.querySelector('.theme-stage')?.className, route: document.querySelector('[data-route-surface]')?.getAttribute('data-route-surface'), running: document.getAnimations().filter(animation => animation.playState === 'running').length }));
    if (!start.focused) throw new Error('Focus WallTouch before tracing');
    const totals = new Map(), threads = new Map();
    session.on('Tracing.dataCollected', ({ value }) => {
      for (const event of value) {
        if (event.ph === 'M' && event.name === 'thread_name') threads.set(`${event.pid}:${event.tid}`, event.args?.name);
        if (event.ph !== 'X' || !Number.isFinite(event.dur)) continue;
        const key = `${event.pid}:${event.tid}:${event.name}`;
        const total = totals.get(key) ?? { pid: event.pid, tid: event.tid, name: event.name, count: 0, inclusiveMs: 0, longestMs: 0 };
        total.count++; total.inclusiveMs += event.dur / 1000; total.longestMs = Math.max(total.longestMs, event.dur / 1000); totals.set(key, total);
      }
    });
    await session.send('Tracing.start', { categories: 'devtools.timeline,cc,gpu,disabled-by-default-devtools.timeline.frame', transferMode: 'ReportEvents' });
    tracing = true;
    await new Promise(resolve => setTimeout(resolve, 5000));
    let timeout;
    const complete = new Promise((resolve, reject) => {
      session.once('Tracing.tracingComplete', resolve);
      timeout = setTimeout(() => reject(new Error('Trace completion exceeded 10 seconds')), 10000);
    });
    await session.send('Tracing.end'); tracing = false;
    try { await complete; } finally { clearTimeout(timeout); }
    const end = await page.evaluate(() => ({ focused: document.hasFocus(), running: document.getAnimations().filter(animation => animation.playState === 'running').length, previewSuppressed: document.querySelector('.theme-preview')?.getAttribute('data-preview-suppressed') }));
    console.log(JSON.stringify({ start, end, note: 'Inclusive event timings overlap; not total CPU time or displayed FPS. Profiling adds overhead.', events: [...totals.values()].sort((left, right) => right.inclusiveMs - left.inclusiveMs).slice(0, 30).map(event => ({ ...event, thread: threads.get(`${event.pid}:${event.tid}`), inclusiveMs: Math.round(event.inclusiveMs), longestMs: Math.round(event.longestMs) })) }, null, 2));
  }
} finally {
  if (tracing) await session?.send('Tracing.end').catch(() => {});
  await browser.close();
}

/* eslint-disable @typescript-eslint/no-require-imports -- Electron's test-only CommonJS startup entry. */
/* global require, process, queueMicrotask, console */
const { app, powerMonitor, shell } = require('electron');
const { resolve, basename, dirname, join } = require('node:path');
const { tmpdir } = require('node:os');
const { Writable, Duplex } = require('node:stream');
const { pathToFileURL } = require('node:url');

const profile = resolve(app.getPath('userData'));
const expectedProfile = process.env.WALLTOUCH_DISPLAY_IDLE_PROFILE;
if (!expectedProfile || profile.toLowerCase() !== resolve(expectedProfile).toLowerCase() ||
    dirname(profile).toLowerCase() !== resolve(tmpdir()).toLowerCase() || !basename(profile).startsWith('wt-display-idle-')) {
  throw new Error('Display-idle bootstrap refuses any non-test profile');
}
globalThis.__displayIdleProbe = { startupGuard: true, idle: 0, idleReads: 0, commands: [], loginItemCalls: [] };
// Child-process stdin is a Socket inheriting Duplex's own write alias. Guard
// both prototypes before the real entry runs, not only Writable's implementation.
for (const prototype of [Writable.prototype, Duplex.prototype]) {
  const originalWrite = prototype.write;
  const guardedWrite = function (chunk, ...args) {
    if (String(chunk).trim() === 'OFF') {
      globalThis.__displayIdleProbe.commands.push('OFF');
      const callback = args.find(argument => typeof argument === 'function');
      if (callback) queueMicrotask(callback);
      return true;
    }
    return originalWrite.call(this, chunk, ...args);
  };
  guardedWrite.__displayIdleSafe = true;
  prototype.write = guardedWrite;
}
powerMonitor.getSystemIdleTime = () => {
  globalThis.__displayIdleProbe.idleReads += 1;
  return globalThis.__displayIdleProbe.idle;
};
app.setLoginItemSettings = settings => { globalThis.__displayIdleProbe.loginItemCalls.push(settings); };
shell.openExternal = async () => { throw new Error('External launches are outside the isolated display-idle check'); };
const archive = join(process.resourcesPath, 'original-app.asar');
app.getAppPath = () => archive;
// No static import: all guards must be armed before startup code can run.
import(pathToFileURL(join(archive, 'dist-release/main/index.js')).href).catch(error => {
  console.error(error);
  app.exit(1);
});

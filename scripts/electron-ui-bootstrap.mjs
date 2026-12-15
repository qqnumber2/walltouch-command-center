// Test-process-only host adapter. Loaded BEFORE the real application entry.
import { app, shell, BrowserWindow } from 'electron';
import { resolve, relative, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
const root = resolve(import.meta.dirname, '..');
const profile = resolve(app.getPath('userData'));
const within = relative(resolve(root, 'artifacts/electron-ui'), profile);
if (!within.startsWith('test-profile-') || within.includes('..') || isAbsolute(within)) throw new Error('UI check requires an isolated test profile');
// Keep routine checks off the user's desktop. All app windows start show:false.
// These overrides exist only in this isolated test process, never in the build.
if (process.env.WALLTOUCH_UI_VISIBLE !== '1') {
  const logicalVisibility = new WeakSet();
  const nativeIsVisible = BrowserWindow.prototype.isVisible;
  const nativeHide = BrowserWindow.prototype.hide;
  BrowserWindow.prototype.show = function () { logicalVisibility.add(this); };
  BrowserWindow.prototype.showInactive = function () { logicalVisibility.add(this); };
  BrowserWindow.prototype.hide = function () { logicalVisibility.delete(this); nativeHide.call(this); };
  BrowserWindow.prototype.isVisible = function () { return logicalVisibility.has(this); };
  BrowserWindow.prototype.focus = function () {};
  app.on('browser-window-created', (_event, window) => {
    window.__wallTouchNativeIsVisible = () => nativeIsVisible.call(window);
    window.setSkipTaskbar(true);
    window.webContents.setBackgroundThrottling(false);
  });
}
// The single-file bootstrap otherwise makes Electron resolve resources from scripts/.
app.getAppPath = () => root;
app.getVersion = () => JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version;
app.setLoginItemSettings = () => {};
shell.openExternal = async () => { throw new Error('External launches are outside the isolated UI check'); };
await import(pathToFileURL(resolve(root, 'dist-release/main/index.js')).href);

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const scriptPath = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(scriptPath), "..");
const formats = ["png", "jpeg", "webp", "gif"];

if (process.versions.electron) {
  const { app, BrowserWindow } = require("electron");
  const directory = process.argv[process.argv.indexOf("--decoder-probe-directory") + 1];
  app.setPath("userData", path.join(directory, "profile"));
  app.setPath("sessionData", path.join(directory, "session"));
  app.setPath("crashDumps", path.join(directory, "crashes"));
  app.setAppLogsPath(path.join(directory, "logs"));
  app.on("window-all-closed", () => {});
  app.whenReady().then(async () => {
    // Exercise the production helper, including its isolated-world Chromium fallback.
    const { createRecipeImageDecoder } = require(path.join(directory, "production-decoder.cjs"));
    const win = new BrowserWindow({ show: false, webPreferences: {
      sandbox: true, contextIsolation: true, partition: "recipe-decoder-probe"
    } });
    const network = [];
    win.webContents.session.webRequest.onBeforeRequest((details, callback) => {
      const external = /^https?:/.test(details.url);
      if (external) network.push(details.url);
      callback({ cancel: external });
    });
    await win.loadURL("data:text/html," + encodeURIComponent(
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; script-src \'none\'"><body></body>'
    ));
    const decode = createRecipeImageDecoder(() => win.webContents);
    for (const format of formats) {
      const bytes = fs.readFileSync(path.join(directory, `fixture.${format}`));
      assert.deepEqual(await decode(bytes, `image/${format}`), { width: 640, height: 360 }, format);
      assert.equal(await decode(Buffer.from("not an image"), `image/${format}`), null, `corrupt ${format}`);
    }
    const webp = fs.readFileSync(path.join(directory, "fixture.webp"));
    assert.equal(await createRecipeImageDecoder(() => null)(webp, "image/webp"), null);
    await win.webContents.executeJavaScriptInIsolatedWorld(1001, [{
      code: "void (Image.prototype.decode = () => new Promise(() => {}));"
    }]);
    const started = Date.now();
    assert.equal(await decode(webp, "image/webp"), null);
    assert.ok(Date.now() - started >= 1400 && Date.now() - started < 5000, "bounded decoder timeout");
    assert.equal(await win.webContents.executeJavaScript("document.images.length"), 0);
    assert.deepEqual(network, []);
    const destroyed = win.webContents;
    const afterDestroy = require("node:events").once(destroyed, "destroyed");
    win.destroy();
    await afterDestroy;
    assert.equal(await createRecipeImageDecoder(() => destroyed)(webp, "image/webp"), null);
    console.log(`PASS recipe image decoder (Electron ${process.versions.electron}): PNG/JPEG/WebP/GIF, corrupt bytes, timeout, absent/destroyed shell, no DOM/network.`);
    app.exit(0);
  }).catch(error => { console.error(error); app.exit(1); });
} else {
  (async () => {
    const directory = fs.mkdtempSync(path.join(tmpdir(), "walltouch-image-decoder-"));
    try {
      const sharp = require("sharp");
      for (const format of formats) await sharp({ create: {
        width: 640, height: 360, channels: 3, background: "#b87932"
      } }).toFormat(format).toFile(path.join(directory, `fixture.${format}`));
      require("esbuild").buildSync({
        entryPoints: [path.join(root, "src/main/recipeImageDecoder.ts")], bundle: true,
        platform: "node", format: "cjs", external: ["electron"],
        outfile: path.join(directory, "production-decoder.cjs")
      });
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      const result = require("node:child_process").spawnSync(require("electron"), [
        scriptPath, "--decoder-probe-directory", directory
      ], { cwd: root, env, windowsHide: true, encoding: "utf8", timeout: 20000 });
      if (result.stdout.trim()) console.log(result.stdout.trim());
      if (result.stderr.trim()) console.error(result.stderr.trim());
      if (result.error) throw result.error;
      assert.equal(result.status, 0, "Electron decoder probe must finish successfully");
    } finally {
      const target = path.resolve(directory);
      assert.equal(path.dirname(target), path.resolve(tmpdir()), "cleanup must stay directly within the temporary directory");
      assert.ok(path.basename(target).startsWith("walltouch-image-decoder-"), "cleanup requires the probe prefix");
      fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  })().catch(error => { console.error(error); process.exitCode = 1; });
}

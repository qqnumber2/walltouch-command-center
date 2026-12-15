import { buildDisplayWatchPackage } from "./display-watch-build.mjs";

const manifest = await buildDisplayWatchPackage(process.argv[2] ?? "resources/display-watch");
console.log(`Display watcher built: ${manifest.executableSha256}`);

import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const project = fileURLToPath(new URL(".", import.meta.url));
// This configuration is exclusively for the loopback browser preview. Electron
// continues to use electron.vite.config.ts and native contact admission.
export default defineConfig({
  root: `${project}/browser-preview`,
  plugins: [react()],
  define: { __WALLTOUCH_BUILD_PROFILE__: JSON.stringify("release") },
  resolve: {
    alias: [{ find: /^(?:.*\/)?Pressable$/, replacement: `${project}/browser-preview/BrowserPressable.tsx` }]
  },
  server: { host: "127.0.0.1", port: 5174, strictPort: true, fs: { allow: [project] } },
  build: { outDir: `${project}/artifacts/browser-preview`, emptyOutDir: true, rollupOptions: { input: `${project}/browser-preview/shell.html` } }
});

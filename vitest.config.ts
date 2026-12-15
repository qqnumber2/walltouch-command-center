import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    maxWorkers: 1,
    globals: true,
    setupFiles: ["src/test/setup.ts"],
    coverage: {
      reporter: ["text", "html"]
    }
  }
});

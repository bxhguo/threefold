import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

/** The dev server can be open to the whole Wi-Fi, so it must never hand out personal files. */
const PERSONAL = /^\/(@fs\/.*\/)?(private(\/|$)|CLAUDE)/i;
const keepPersonalFilesPrivate: Plugin = {
  name: "keep-personal-files-private",
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const path = decodeURIComponent((request.url ?? "/").split("?")[0]!).replace(/\/{2,}/g, "/");
      if (!PERSONAL.test(path)) return next();
      response.statusCode = 403;
      response.end("Not available");
    });
  },
};

export default defineConfig({
  plugins: [react(), keepPersonalFilesPrivate],
  server: { fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/private/**", "**/CLAUDE*.md"] } },
  test: { include: ["tests/**/*.test.ts"] },
});

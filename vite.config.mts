import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { phoneCertificate } from "./scripts/phoneCertificate.mts";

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

export default defineConfig(({ mode }) => ({
  plugins: [react(), keepPersonalFilesPrivate],
  // `npm run phone` runs beside `npm run dev`, so it keeps its own cache.
  cacheDir: mode === "phone" ? "node_modules/.vite-phone" : "node_modules/.vite",
  server: {
    fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/private/**", "**/CLAUDE*.md"] },
    ...(mode === "phone" && { https: phoneCertificate(import.meta.dirname) }),
  },
  test: { include: ["tests/**/*.test.ts"] },
}));

import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { phoneCertificate } from "./scripts/phoneCertificate.mts";

/** The dev server can be open to the whole Wi-Fi, so it must never hand out personal files. */
const PERSONAL = /^\/(@fs\/.*\/)?(private(\/|$)|CLAUDE|SPEC\.md|threefold-backup)/i;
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

/** react-chessboard has dnd-kit built into it, so Vite can't see that its licence is needed too. */
const LICENCES = "licences.txt";
const addHiddenLicence: Plugin = {
  name: "add-hidden-licence",
  apply: "build",
  writeBundle({ dir }) {
    const text = readFileSync(join(import.meta.dirname, "node_modules/@dnd-kit/core/LICENSE"), "utf8");
    appendFileSync(join(dir!, LICENCES), `\n## @dnd-kit, inside react-chessboard (MIT)\n\n${text}`);
  },
};

/** GitHub Pages serves the site from a folder with the repo's name. A wrong name here breaks the engine online only. */
const folder = `/${process.env.GITHUB_REPOSITORY?.split("/")[1] ?? "threefold"}/`;

export default defineConfig(({ mode, command, isPreview }) => ({
  base: command === "build" || isPreview ? folder : "/",
  build: { license: { fileName: LICENCES } },
  plugins: [react(), keepPersonalFilesPrivate, addHiddenLicence],
  // `npm run phone` runs beside `npm run dev`, so it keeps its own cache.
  cacheDir: mode === "phone" ? "node_modules/.vite-phone" : "node_modules/.vite",
  server: {
    fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/private/**", "**/CLAUDE*.md", "**/SPEC.md", "**/threefold-backup*.json"] },
    ...(mode === "phone" && { https: phoneCertificate(import.meta.dirname) }),
  },
  test: { include: ["tests/**/*.test.ts"] },
}));

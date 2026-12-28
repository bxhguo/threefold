import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { type Plugin, runnerImport } from "vite";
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

/** Licences Vite can't see are needed: react-chessboard has dnd-kit built into it, and Hallmark's styles were copied in. */
const LICENCES = "licences.txt";
const HIDDEN = [
  ["@dnd-kit, inside react-chessboard (MIT)", "node_modules/@dnd-kit/core/LICENSE"],
  ["Hallmark, part of the styles (MIT)", "src/hallmark-LICENSE.txt"],
] as const;
const addHiddenLicences: Plugin = {
  name: "add-hidden-licences",
  apply: "build",
  writeBundle({ dir }) {
    for (const [name, file] of HIDDEN) {
      appendFileSync(join(dir!, LICENCES), `\n## ${name}\n\n${readFileSync(join(import.meta.dirname, file), "utf8")}`);
    }
  },
};

/** Draws the app into the front page. */
const drawFrontPage: Plugin = {
  name: "draw-front-page",
  transformIndexHtml: {
    order: "pre",
    async handler(html, { filename }) {
      if (!filename.endsWith("index.html")) return;
      const { module } = await runnerImport<typeof import("./src/front/pictures.tsx")>(join(import.meta.dirname, "src/front/pictures.tsx"));
      return module.fillFrontPage(html, process.env.VITE_SOURCE_URL);
    },
  },
};

/** GitHub Pages serves the site from a folder with the repo's name. A wrong name here breaks the engine online only. */
const folder = `/${process.env.GITHUB_REPOSITORY?.split("/")[1] ?? "threefold"}/`;

export default defineConfig(({ mode, command, isPreview }) => ({
  base: command === "build" || isPreview ? folder : "/",
  build: { license: { fileName: LICENCES }, rolldownOptions: { input: ["index.html", "app.html"] } },
  plugins: [react(), keepPersonalFilesPrivate, addHiddenLicences, drawFrontPage],
  // `npm run phone` runs beside `npm run dev`, so it keeps its own cache.
  cacheDir: mode === "phone" ? "node_modules/.vite-phone" : "node_modules/.vite",
  server: {
    fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/private/**", "**/CLAUDE*.md", "**/SPEC.md", "**/threefold-backup*.json"] },
    ...(mode === "phone" && { https: phoneCertificate(import.meta.dirname) }),
  },
  test: { include: ["tests/**/*.test.ts"] },
}));

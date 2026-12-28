import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { expect, it } from "vitest";

// `npm run phone` opens the dev server to the whole Wi-Fi.
it("never hands out personal files from the dev server", async () => {
  const root = join(import.meta.dirname, "..");
  const server = await createServer({
    root, configFile: join(root, "vite.config.mts"), logLevel: "silent", cacheDir: join(tmpdir(), "threefold-sharing-test"),
    server: { port: 0, host: "127.0.0.1", hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    await server.listen();
    // Joined as text, because `new URL("//name")` would go to another site.
    const { origin } = new URL(server.resolvedUrls!.local[0]!);
    const status = async (path: string) => (await fetch(origin + path)).status;
    expect(await status("/package.json")).toBe(200);
    for (const file of ["CLAUDE.md", "CLAUDE.local.md", "SPEC.md", "threefold-backup-2026-01-01.json", "private/phone-certificate/key.pem"]) {
      for (const path of [`/${file}`, `//${file}`, `/${file}?raw`, `/${encodeURIComponent(file)}`, `/@fs${encodeURI(join(root, file))}`]) {
        expect([path, await status(path)]).toEqual([path, 403]);
      }
    }
  } finally {
    await server.close();
  }
}, 20_000);

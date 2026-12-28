import { afterEach, expect, it, vi } from "vitest";
import { startEngine } from "../src/engine/worker.ts";

/** A worker that fails as soon as it's asked something, as when its script can't be loaded. */
class BrokenWorker {
  static made: BrokenWorker[] = [];
  onerror: ((event: { message: string }) => void) | null = null;
  terminate = vi.fn();
  url: string;
  constructor(url: string) {
    this.url = url;
    BrokenWorker.made.push(this);
  }
  postMessage() {
    setTimeout(() => this.onerror?.({ message: "" }));
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  BrokenWorker.made = [];
});

it("says so when the engine can't be downloaded, instead of waiting forever", async () => {
  vi.stubGlobal("Worker", BrokenWorker);
  for (const answer of [async () => new Response("", { status: 404 }), async () => Promise.reject(new TypeError("Failed to fetch"))]) {
    vi.stubGlobal("fetch", answer);
    await expect(startEngine()).rejects.toThrow("The engine couldn't be downloaded.");
  }
  expect(BrokenWorker.made).toEqual([]);
});

it("downloads the engine once, hands it to each worker, and closes a worker that won't start", async () => {
  const asked: string[] = [];
  vi.stubGlobal("Worker", BrokenWorker);
  vi.stubGlobal("fetch", async (url: string) => (asked.push(url), new Response("")));
  for (let i = 0; i < 2; i++) await expect(startEngine()).rejects.toThrow("The engine failed to load");
  expect(asked).toEqual([expect.stringMatching(/stockfish.*\.wasm$/)]);
  expect(BrokenWorker.made.map(({ url, terminate }) => [url, terminate.mock.calls.length])).toEqual(Array(2).fill([expect.stringMatching(/\.js#blob%3A/), 1]));
});

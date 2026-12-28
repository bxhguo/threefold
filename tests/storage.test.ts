import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type GameReview } from "../src/analysis/analyze.ts";
import { DEPTH, ENGINE, SAVED_LINE } from "../src/analysis/constants.ts";
import { BrowserStore } from "../src/library/browserStore.ts";
import { MemoryStore } from "../src/library/memoryStore.ts";
import { hasResult, type ImportJob, type SavedGame, type Store } from "../src/library/saved.ts";

const game = (id: string, change: Partial<SavedGame> = {}): SavedGame => ({ id, pgn: `1. e4 ${id}`, kind: "blitz", endedAt: 1, plies: 1, results: {}, ...change });
const line = { cp: 0, mate: null, pv: Array(30).fill("e2e4") };
const review = (depth: number) => ({ depth, engine: ENGINE.version, moves: [{ best: line, played: line }], accuracy: { white: 90, black: 80 } }) as unknown as GameReview;
const job: ImportJob = { username: "bob", months: ["2026/12"], total: 1, added: 0, known: 0, variants: 0, short: 0 };

beforeEach(() => vi.stubGlobal("indexedDB", new IDBFactory()));

// The other tests use the one in memory, so it has to behave like the real one.
describe.each<[string, () => Promise<Store>]>([
  ["the browser's database", BrowserStore.open],
  ["memory", async () => new MemoryStore()],
])("saving in %s", (_, open) => {
  it("adds only new games, and leaves the others alone apart from a missing side", async () => {
    const store = await open();
    expect(await store.addGames([game("a"), game("b", { side: "w" })])).toHaveLength(2);
    expect(await store.addGames([game("a", { pgn: "changed", side: "b" }), game("b", { side: "b" }), game("c")])).toEqual([game("c")]);
    expect(await store.games()).toEqual([game("a", { side: "b" }), game("b", { side: "w" }), game("c")]);
  });

  it("keeps Quick and Full reviews apart, with shortened lines and a note on the game", async () => {
    const store = await open();
    await store.addGames([game("a", { problem: "The engine stopped" })]);
    await store.saveReview("a", review(DEPTH.quick));
    const saved = (await store.saveReview("a", review(DEPTH.full)))!;
    expect(saved.problem).toBeUndefined();
    expect(saved).toEqual(await store.game("a"));
    for (const depth of [DEPTH.quick, DEPTH.full]) {
      expect(hasResult(saved, depth)).toBe(true);
      expect((await store.review("a", depth))!.depth).toBe(depth);
    }
    expect((await store.review("a", DEPTH.quick))!.moves[0]!.best.pv).toHaveLength(SAVED_LINE);
    expect(await store.review("b", DEPTH.quick)).toBeUndefined();
  });

  it("changes a game in one step, and gives nothing for one that isn't there", async () => {
    const store = await open();
    await store.addGames([game("a")]);
    const add = (ply: number) => store.change("a", (saved) => ({ ...saved, practice: { ...saved.practice, [ply]: { solved: 1, last: 0, due: null } } }));
    await Promise.all([1, 2, 3].map(add));
    expect(Object.keys((await store.game("a"))!.practice!)).toEqual(["1", "2", "3"]);
    expect(await store.change("b", (saved) => saved)).toBeUndefined();
    expect(await store.saveReview("b", review(DEPTH.quick))).toBeUndefined();
  });

  it("saves settings together with the games, starting from what's there now", async () => {
    const store = await open();
    expect(await store.settings()).toEqual({ job: null, paused: false });
    await store.saveSettings(() => ({ job }));
    await store.saveSettings(() => ({ paused: true }));
    await store.addGames([game("a")], (added, now) => ({ job: { ...now.job!, added: added.length } }));
    expect(await store.settings()).toEqual({ job: { ...job, added: 1 }, paused: true });
  });
});

describe("the browser's database", () => {
  it("still has everything after closing and opening again", async () => {
    const before = await BrowserStore.open();
    await before.addGames([game("a")], () => ({ job }));
    await before.saveReview("a", review(DEPTH.quick));
    const after = await BrowserStore.open();
    expect(await after.games()).toEqual(await before.games());
    expect(await after.review("a", DEPTH.quick)).toEqual(await before.review("a", DEPTH.quick));
    expect((await after.settings()).job).toEqual(job);
  });

  it("saves all of a step or none of it", async () => {
    const store = await BrowserStore.open();
    await expect(store.addGames([game("a")], () => { throw new Error("stopped halfway"); })).rejects.toThrow("stopped halfway");
    expect(await store.games()).toEqual([]);
    // Something the database can't hold, after the review itself has been written.
    await store.addGames([game("a")]);
    const bad = { ...review(DEPTH.quick), accuracy: { white: () => {} } } as unknown as GameReview;
    await expect(store.saveReview("a", bad)).rejects.toThrow();
    expect(await store.review("a", DEPTH.quick)).toBeUndefined();
    expect(await store.game("a")).toEqual(game("a"));
  });
});

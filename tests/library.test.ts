import { describe, expect, it, vi } from "vitest";
import { analyzeGame, type GameReview } from "../src/analysis/analyze.ts";
import { DEPTH, ENGINE, SAVED_LINE } from "../src/analysis/constants.ts";
import { parseGame } from "../src/analysis/game.ts";
import { countPlies, endedAt, kindOf, readHeaders } from "../src/analysis/pgnFile.ts";
import { makeBackup, readBackup } from "../src/library/backup.ts";
import { type ApiGame, chooseGames, gamesInMonth, monthsWithGames } from "../src/library/chessCom.ts";
import { Library, type LibraryOptions, monthsLeft, needsReview } from "../src/library/library.ts";
import { MemoryStore } from "../src/library/memoryStore.ts";
import { GAMES } from "./helpers/games.ts";
import { startScriptedEngine } from "./helpers/scriptedEngine.ts";

const MOVES = "1. e4 {[%clk 0:02:59]} 1... e5 {[%clk 0:02:58]} 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O";
const uuid = (n: number) => `00000000-0000-11f0-a9ba-${String(n).padStart(12, "0")}`;

function apiGame(n: number, change: Partial<ApiGame> & { moves?: string } = {}): ApiGame {
  const { moves = MOVES, ...rest } = change;
  const pgn = `[Event "Live Chess"]\n[White "Alice"]\n[Black "bob"]\n[Result "1-0"]\n[TimeControl "180+2"]\n[Date "2026.12.24"]\n[Link "https://www.chess.com/game/live/${uuid(n)}"]\n\n${moves} 1-0\n`;
  return { rules: "chess", uuid: uuid(n), pgn, time_class: "blitz", end_time: 1000 + n, ...rest };
}

/** Pretends to be chess.com, and remembers what it was asked for. */
function chessCom(months: Record<string, ApiGame[]>) {
  const asked: string[] = [];
  let open = 0;
  const fetch = (async (url: string) => {
    expect(++open).toBe(1);
    await new Promise((resolve) => setTimeout(resolve));
    open--;
    const month = url.match(/\/games\/(\d{4}\/\d{2})$/)?.[1];
    asked.push(month ?? "archives");
    if (!month) return Response.json({ archives: Object.keys(months).map((m) => `https://api.chess.com/pub/player/bob/games/${m}`) });
    return Response.json({ games: months[month] });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
}

function openLibrary(store: MemoryStore, options: Partial<LibraryOptions> = {}, names = ["bob"]) {
  return new Library({
    openStore: async () => store,
    startEngine: startScriptedEngine,
    engines: 3,
    readNames: () => names,
    saveNames: (next) => (names = next),
    ...options,
  });
}
/** Two ends of a channel, as two open tabs have. */
function twoTabs() {
  type Channel = NonNullable<LibraryOptions["channel"]>;
  const tabs: Channel[] = [0, 1].map((i) => ({
    onmessage: null,
    postMessage: (data) => void setTimeout(() => tabs[1 - i]!.onmessage?.call(tabs[1 - i] as BroadcastChannel, { data: structuredClone(data) } as MessageEvent)),
  }));
  return tabs as [Channel, Channel];
}
const allReviewed = (library: Library, count: number) =>
  vi.waitFor(() => {
    const { games } = library.getState();
    expect(games).toHaveLength(count);
    expect(games.filter(({ saved }) => needsReview(saved))).toHaveLength(0);
  }, 5000);

describe("reading PGN headers", () => {
  it("groups time controls as chess.com does, counting 40 moves of increment", () => {
    const expected = { "60": "bullet", "120+1": "bullet", "180": "blitz", "180+2": "blitz", "300+5": "blitz", "600": "rapid", "120+12": "rapid", "1/259200": "daily", "-": "other" };
    expect(Object.fromEntries(Object.keys(expected).map((control) => [control, kindOf(control)]))).toEqual(expected);
  });

  it("counts half-moves without playing them", () => {
    expect(countPlies(apiGame(1).pgn!)).toBe(9);
    for (const pgn of Object.values(GAMES)) expect(countPlies(pgn)).toBe(parseGame(pgn).moves.length);
    expect(countPlies('[Event "x"]\n\n*')).toBe(0);
  });

  it("finds when a game ended", () => {
    expect(endedAt({ EndDate: "2025.03.18", EndTime: "03:00:53", UTCDate: "2025.03.17", UTCTime: "23:49:19" })).toBe(Date.UTC(2025, 2, 18, 3, 0, 53) / 1000);
    expect(endedAt({ Date: "1858.??.??" })).toBe(0);
  });
});

describe("chess.com", () => {
  it("leaves out variants and games that ended before move 5", () => {
    const eight = MOVES.replace(" 5. O-O", "");
    const chosen = chooseGames([apiGame(1), { rules: "bughouse", uuid: uuid(2) }, apiGame(3, { moves: eight }), apiGame(4, { rules: "chess960" })]);
    expect(chosen).toMatchObject({ variants: 2, short: 1 });
    expect(chosen.games).toEqual([{ id: uuid(1), pgn: apiGame(1).pgn, kind: "blitz", endedAt: 1001, plies: 9, results: {} }]);
  });

  it("waits longer each time chess.com refuses, then carries on", async () => {
    const answers = [429, 429, 503, 200];
    const slept: number[] = [];
    const fetch = (async () => {
      const status = answers.shift()!;
      return status === 200 ? Response.json({ games: [apiGame(1)] }) : new Response("", { status });
    }) as typeof globalThis.fetch;
    const games = await gamesInMonth("bob", "2026/12", { fetch, sleep: async (s) => void slept.push(s) });
    expect(games).toHaveLength(1);
    expect(slept).toEqual([5, 15, 30]);
  });

  it("treats a blocked or dropped request the same way, and gives up in the end", async () => {
    const fetch = (async () => { throw new TypeError("Failed to fetch"); }) as typeof globalThis.fetch;
    const why: string[] = [];
    await expect(monthsWithGames("bob", { fetch, sleep: async () => {}, onWait: (_, reason) => why.push(reason) })).rejects.toThrow("can't be reached");
    expect(why).toEqual(Array(4).fill("unreachable"));
  });

  it("says when there is no such player", async () => {
    const fetch = (async () => new Response("{}", { status: 404 })) as typeof globalThis.fetch;
    await expect(monthsWithGames(" nobody ", { fetch })).rejects.toThrow("Chess.com has no player called nobody.");
  });

  it("lists the months newest first", async () =>
    expect(await monthsWithGames("bob", chessCom({ "2025/03": [], "2026/12": [], "2026/04": [] }))).toEqual(["2026/12", "2026/04", "2025/03"]));
});

describe("importing", () => {
  const months = { "2026/12": [apiGame(5), apiGame(4), { rules: "bughouse" }], "2026/11": [apiGame(3), apiGame(2)], "2026/10": [apiGame(1)] };

  it("saves and reviews every game, one request at a time", async () => {
    const site = chessCom(months);
    const library = openLibrary(new MemoryStore(), { asking: site });
    await library.startImport("Bob", ["2026/12", "2026/11", "2026/10"]);
    await allReviewed(library, 5);
    expect(site.asked).toEqual(["2026/12", "2026/11", "2026/10"]);
    expect(library.getState().importing?.job).toMatchObject({ months: [], total: 3, added: 5, known: 0, variants: 1 });
    expect(library.getState().games.map(({ saved }) => saved.endedAt)).toEqual([1005, 1004, 1003, 1002, 1001]);
    expect(library.getState().games.every(({ side }) => side === "b")).toBe(true);
    expect(library.getState().usernames).toEqual(["bob"]);
  });

  it("carries on with the months that were left when the page closed", async () => {
    const store = new MemoryStore();
    const site = chessCom(months);
    const stuck = (async (url: string) => (url.endsWith("2026/11") ? new Promise(() => {}) : site.fetch(url))) as typeof globalThis.fetch;
    const before = openLibrary(store, { asking: { fetch: stuck } });
    await before.startImport("bob", ["2026/12", "2026/11", "2026/10"]);
    await allReviewed(before, 2);

    const after = openLibrary(store, { asking: site });
    await allReviewed(after, 5);
    expect(site.asked).toEqual(["2026/12", "2026/11", "2026/10"]);
    expect(after.getState().importing?.job).toMatchObject({ added: 5, variants: 1 });
    expect((await store.settings()).job).toBeNull();
  });

  it("adds nothing twice", async () => {
    const store = new MemoryStore();
    const library = openLibrary(store, { asking: chessCom(months) });
    await library.startImport("bob", ["2026/12"]);
    await allReviewed(library, 2);
    await library.startImport("bob", ["2026/12", "2026/10"]);
    await allReviewed(library, 3);
    expect(library.getState().importing?.job).toMatchObject({ added: 1, known: 2 });
  });

  it("carries on with the first import when another is started, also under another name", async () => {
    const site = chessCom({ ...months, "2026/09": [apiGame(6)] });
    const store = new MemoryStore();
    const library = openLibrary(store, { asking: site });
    await library.startImport("bob", ["2026/12", "2026/11"]);
    // The month that is still waiting isn't fetched twice.
    await library.startImport("BOB", ["2026/11", "2026/10"]);
    await library.startImport("carol", ["2026/09"]);
    expect(monthsLeft(library.getState().importing!.job)).toBe(4);
    await allReviewed(library, 6);
    expect(site.asked).toEqual(["2026/12", "2026/11", "2026/10", "2026/09"]);
    expect(library.getState().importing?.job).toMatchObject({ months: [], total: 4, added: 6, variants: 1 });
    expect((await store.settings()).job).toBeNull();
  });

  it("does the same when the other import is started in another tab, which can also stop them", async () => {
    const [here, there] = twoTabs();
    const store = new MemoryStore();
    let names = ["bob"];
    const shared = { asking: chessCom(months), readNames: () => names, saveNames: (next: string[]) => (names = next) };
    const first = openLibrary(store, { ...shared, channel: here });
    const second = openLibrary(store, { ...shared, channel: there, whenAlone: (_, waiting) => waiting() });
    await Promise.all([first.ready, second.ready]);
    await first.startImport("bob", ["2026/12"]);
    await second.startImport("bob", ["2026/11", "2026/10"]);
    await allReviewed(first, 5);
    expect(shared.asking.asked).toEqual(["2026/12", "2026/11", "2026/10"]);
    await vi.waitFor(() => expect(second.getState().importing?.job).toMatchObject({ months: [], total: 3, added: 5 }));

    await first.startImport("bob", ["2026/12", "2026/11", "2026/10"]);
    await second.endImport();
    await vi.waitFor(() => expect(first.getState().importing).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await store.settings()).job).toBeNull();
    expect(shared.asking.asked.length).toBeLessThan(6);
  });

  it("says so when an import can't be saved", async () => {
    const store = new MemoryStore();
    vi.spyOn(store, "saveSettings").mockRejectedValue(new Error("no space left"));
    const library = openLibrary(store, { asking: chessCom(months) });
    await expect(library.startImport("bob", ["2026/12"])).rejects.toThrow("no space left");
    expect(library.getState().importing).toBeNull();
  });

  it("keeps the months that are left when chess.com stops answering, and can be stopped", async () => {
    const store = new MemoryStore();
    const fetch = (async () => new Response("", { status: 403 })) as typeof globalThis.fetch;
    const library = openLibrary(store, { asking: { fetch } });
    await library.startImport("bob", ["2026/12"]);
    await vi.waitFor(() => expect(library.getState().importing?.problem).toBe("Chess.com refused the request (403)."));
    expect((await store.settings()).job?.months).toEqual(["2026/12"]);
    await library.endImport();
    expect(library.getState().importing).toBeNull();
    expect((await store.settings()).job).toBeNull();
  });
});

describe("background reviews", () => {
  const games = (n: number) => chooseGames(Array.from({ length: n }, (_, i) => apiGame(i + 1))).games;
  const filled = async (n: number) => {
    const store = new MemoryStore();
    await store.addGames(games(n));
    return store;
  };
  /** Counts how often each game's first position is searched. Every search of it is one review. */
  const counting = () => {
    const starts = { reviews: 0 };
    return { starts, startEngine: () => startScriptedEngine({ onSearch: (moves) => void (moves.length === 0 && starts.reviews++) }) };
  };

  it("reviews each game once, however many engines there are, and never again after reopening", async () => {
    const store = await filled(12);
    // The opening move is Best or not, so the first position takes one search or two.
    const once = counting();
    await allReviewed(openLibrary(store, { startEngine: once.startEngine, engines: 1 }), 12);
    const shared = counting();
    await allReviewed(openLibrary(await filled(12), { startEngine: shared.startEngine, engines: 5 }), 12);
    expect(shared.starts.reviews).toBe(once.starts.reviews);

    const again = counting();
    await allReviewed(openLibrary(store, { startEngine: again.startEngine }), 12);
    expect(again.starts.reviews).toBe(0);
  });

  it("does only what's left after closing halfway", async () => {
    const store = await filled(8);
    let done = 0;
    const halting = () => startScriptedEngine({ onSearch: (moves) => (moves.length === 0 && ++done > 6 ? new Promise(() => {}) : undefined) });
    const before = openLibrary(store, { startEngine: halting, engines: 1 });
    await vi.waitFor(() => expect(before.getState().games.filter(({ saved }) => !needsReview(saved)).length).toBeGreaterThan(1));
    const left = (await store.games()).filter(needsReview).length;
    expect(left).toBeGreaterThan(1);
    const after = counting();
    await allReviewed(openLibrary(store, { startEngine: after.startEngine }), 8);
    expect(after.starts.reviews).toBe(left * 2);
  });

  it("pauses between moves, stays paused after reopening, and resumes", async () => {
    const store = await filled(6);
    let searches = 0;
    const startEngine = () => startScriptedEngine({ onSearch: () => void searches++ });
    const library = openLibrary(store, { startEngine });
    await vi.waitFor(() => expect(searches).toBeGreaterThan(5));
    await library.setPaused(true);
    await new Promise((resolve) => setTimeout(resolve, 60));
    const settled = searches;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(searches).toBe(settled);

    const reopened = openLibrary(store, { startEngine });
    await reopened.ready;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(reopened.getState().paused).toBe(true);
    expect(searches).toBe(settled);
    await reopened.setPaused(false);
    await allReviewed(reopened, 6);
  });

  it("gives up on a game that breaks the engine twice, and reviews the rest", async () => {
    const store = await filled(3);
    const bad = chooseGames([apiGame(9, { moves: MOVES.replace("5. O-O", "5. d3") })]).games[0]!;
    const unreadable = chooseGames([apiGame(10, { moves: MOVES.replace("5. O-O", "5. Qh8") })]).games[0]!;
    await store.addGames([{ ...bad, pgn: bad.pgn.replace("1. e4", "1. a4").replace("3. Bb5 a6 4. Ba4 Nf6 5. d3", "3. e3 a6 4. d3 Nf6 5. c3") }, unreadable]);
    let crashes = 0;
    const startEngine = () => startScriptedEngine({ onSearch: (moves) => { if (moves.length === 3 && moves[0] === "a2a4") { crashes++; throw new Error("out of memory"); } } });
    const library = openLibrary(store, { startEngine });
    await allReviewed(library, 5);
    expect(crashes).toBe(2);
    const problems = library.getState().games.flatMap(({ saved }) => saved.problem ?? []);
    expect(problems.sort()).toEqual(["The engine stopped: out of memory", "This game has a move that can't be played: Qh8."]);
  });

  it("stops with a reason when the engine won't start or nothing can be saved, and can try again", async () => {
    let broken = true;
    const library = openLibrary(await filled(4), { startEngine: () => (broken ? Promise.reject(new Error("The engine failed to load")) : startScriptedEngine()) });
    await vi.waitFor(() => expect(library.getState().problem).toBe("The engine failed to load"));
    broken = false;
    library.retryReviews();
    await allReviewed(library, 4);

    const store = await filled(4);
    const save = vi.spyOn(store, "saveReview").mockRejectedValue(new Error("no space left"));
    const full = openLibrary(store);
    await vi.waitFor(() => expect(full.getState().problem).toBe("Results can't be saved: no space left"));
    save.mockRestore();
    full.retryReviews();
    await allReviewed(full, 4);
  });

  it("waits while the review page works on a game, and leaves that game to it", async () => {
    const store = await filled(6);
    let searches = 0;
    const library = openLibrary(store, { startEngine: () => startScriptedEngine({ onSearch: () => void searches++ }) });
    await vi.waitFor(() => expect(library.getState().active.size).toBe(3));
    const id = library.getState().active.keys().next().value!;
    const releases = [library.claim(id), library.claim(uuid(1))];
    await new Promise((resolve) => setTimeout(resolve, 60));
    const settled = searches;
    releases[0]!();
    releases[0]!();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(searches).toBe(settled);
    expect((await store.games()).filter(needsReview).length).toBeGreaterThan(0);
    releases[1]!();
    await allReviewed(library, 6);
  });

  it("ignores games where neither player is me, until I add the name", async () => {
    const library = openLibrary(await filled(2), {}, []);
    await library.ready;
    expect(library.getState().games).toHaveLength(0);
    library.addUsername(" Alice ");
    await vi.waitFor(() => expect(library.getState().games.map(({ side }) => side)).toEqual(["w", "w"]));
  });
});

describe("saving an opened game", () => {
  const PASTED = '[White "Carol"]\n[Black "Dan"]\n[TimeControl "600"]\n\n1. e4 e5 (1... c5 2. Nf3 $1 d6) 2. Nf3 Nc6 *';

  it("remembers the side I picked, and gives a pasted copy the same key as an imported one", async () => {
    const library = openLibrary(new MemoryStore());
    const id = await library.keep(parseGame(PASTED), PASTED, "w");
    expect(id).toMatch(/^hash-/);
    expect(library.sideOf(id, readHeaders(PASTED))).toBe("w");
    expect(library.getState().games[0]!.saved).toMatchObject({ kind: "rapid", plies: 4, side: "w" });
    expect(await library.keep(parseGame(apiGame(1).pgn!), apiGame(1).pgn!, "b")).toBe(uuid(1));
    expect(library.getState().games.find(({ saved }) => saved.id === uuid(1))?.saved.side).toBeUndefined();
  });

  it("lets me change the side I picked, also to neither, but not just by opening the game again", async () => {
    const library = openLibrary(new MemoryStore());
    const game = parseGame(PASTED);
    await library.pickSide(game, PASTED, "w");
    await library.pickSide(game, PASTED, "b");
    expect(library.getState().games.map(({ side }) => side)).toEqual(["b"]);
    // Going back to a screen from before the change opens it with the old side.
    const id = await library.keep(game, PASTED, "w");
    expect(library.sideOf(id, game.headers)).toBe("b");
    await library.pickSide(game, PASTED, null);
    await library.keep(game, PASTED, "w");
    expect(library.sideOf(id, game.headers, "w")).toBeNull();
    expect(library.getState().games).toEqual([]);
  });

  it("redoes results from another engine version", async () => {
    const store = new MemoryStore();
    const library = openLibrary(store);
    const id = await library.keep(parseGame(PASTED), PASTED, "w");
    const release = library.claim(id);
    const review = await analyzeGame(parseGame(PASTED), await startScriptedEngine(), { depth: DEPTH.quick });
    await library.saveReview(id, review);
    expect(await library.savedReview(id, DEPTH.quick)).toBeDefined();
    await library.saveReview(id, { ...review, engine: "older" });
    expect(await library.savedReview(id, DEPTH.quick)).toBeUndefined();
    release();
  });
});

describe("backups", () => {
  const PASTED = '[White "Carol"]\n[Black "Dan"]\n\n1. e4 e5 (1... c5 2. Nf3 $1 d6) 2. Nf3 Nc6 *';
  const fill = async () => {
    const store = new MemoryStore();
    await store.addGames(chooseGames([apiGame(1), apiGame(2)]).games);
    const library = openLibrary(store);
    await library.keep(parseGame(PASTED), PASTED, "w");
    await allReviewed(library, 3);
    return { store, library };
  };

  it("brings everything back on another device, and changes nothing the second time", async () => {
    const { store, library } = await fill();
    const text = await (await library.makeBackup()).text();
    const other = new MemoryStore();
    const restored = openLibrary(other, { startEngine: () => Promise.reject(new Error("nothing should need a review")) }, []);
    expect(await restored.restore(text)).toEqual({ games: 3, reviews: 3 });
    const byId = (games: { id: string }[]) => games.sort((a, b) => a.id.localeCompare(b.id));
    expect(byId(await other.games())).toEqual(byId(await store.games()));
    for (const { id } of await store.games()) expect(await other.review(id, DEPTH.quick)).toEqual(await store.review(id, DEPTH.quick));
    expect(restored.getState().usernames).toEqual(["bob"]);
    expect(restored.getState().problem).toBeNull();
    expect(await restored.restore(text)).toEqual({ games: 0, reviews: 0 });
  });

  it("shows the games it did save when it runs out of space, and carries on from there", async () => {
    const { library } = await fill();
    const text = await (await library.makeBackup()).text();
    const store = new MemoryStore();
    const save = vi.spyOn(store, "saveReview").mockRejectedValue(new Error("no space left"));
    let names: string[] = [];
    const options = { startEngine: () => new Promise<never>(() => {}), readNames: () => names, saveNames: (next: string[]) => (names = next) };
    const restored = openLibrary(store, options);
    await expect(restored.restore(text)).rejects.toThrow("Only part of that backup could be saved.");
    expect(restored.getState().games).toHaveLength(3);
    const reopened = openLibrary(store, options);
    await reopened.ready;
    expect(reopened.getState().games).toHaveLength(3);
    save.mockRestore();
    expect(await reopened.restore(text)).toEqual({ games: 0, reviews: 3 });
  });

  it("refuses other files, damaged ones and newer ones without saving anything", async () => {
    const { store } = await fill();
    const good = JSON.parse(await (await makeBackup(store, [])).text());
    const cut = structuredClone(good);
    cut.reviews[0].review.moves.pop();
    expect(() => readBackup("not json")).toThrow("That isn't a Threefold backup.");
    expect(() => readBackup('{"games":[]}')).toThrow("That isn't a Threefold backup.");
    expect(() => readBackup(JSON.stringify(cut))).toThrow("damaged");
    expect(() => readBackup(JSON.stringify({ ...good, games: [...good.games, { id: 5 }] }))).toThrow("damaged");
    expect(() => readBackup(JSON.stringify({ ...good, version: 99 }))).toThrow("newer version");
    const target = new MemoryStore();
    await expect(openLibrary(target).restore(JSON.stringify(cut))).rejects.toThrow("damaged");
    expect(await target.games()).toEqual([]);
  });

  it("shortens long engine lines when saving", async () => {
    const store = new MemoryStore();
    await store.addGames(chooseGames([apiGame(1)]).games);
    const line = { cp: 0, mate: null, pv: Array(30).fill("e2e4") };
    const move = { best: line, played: line } as GameReview["moves"][number];
    await store.saveReview(uuid(1), { depth: DEPTH.quick, engine: ENGINE.version, moves: [move], accuracy: { white: 1, black: 2 } } as GameReview);
    const saved = (await store.review(uuid(1), DEPTH.quick))!.moves[0]!;
    expect(saved.best.pv).toHaveLength(SAVED_LINE);
    expect(saved.played).toBe(saved.best);
  });
});

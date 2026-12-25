import { Chess, type Color } from "chess.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { analyzeGame, type GameReview, gradeFor } from "../src/analysis/analyze.ts";
import { DEPTH, ENGINE } from "../src/analysis/constants.ts";
import { type Game, parseGame, uci } from "../src/analysis/game.ts";
import type { Engine, Line, Position, SearchOptions } from "../src/engine/engine.ts";
import { Library, type LibraryOptions, needsPuzzles } from "../src/library/library.ts";
import { MemoryStore } from "../src/library/memoryStore.ts";
import type { SavedGame } from "../src/library/saved.ts";
import { type GameFacts, gameFacts } from "../src/patterns/facts.ts";
import { findPatterns } from "../src/patterns/patterns.ts";
import { findPuzzles, type FoundPuzzle, judge } from "../src/practice/puzzles.ts";
import { listPuzzles, matches, type Puzzle, queueOf, standingOf } from "../src/practice/queue.ts";
import { answered, isDue, isRetired, type Progress } from "../src/practice/schedule.ts";
import { startNodeEngine } from "./helpers/nodeEngine.ts";
import { startScriptedEngine } from "./helpers/scriptedEngine.ts";

const at = (day: number, hour = 12, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

describe("the schedule", () => {
  const solveOn = (days: number[]) => days.reduce<Progress | undefined>((progress, day) => answered(progress, true, at(day)), undefined)!;

  it("brings a solved puzzle back after 1, 3 and 7 days, then retires it", () => {
    const due = [[1], [1, 2], [1, 2, 5]].map((days) => solveOn(days).due);
    expect(due).toEqual([at(2, 0), at(5, 0), at(12, 0)]);
    const done = solveOn([1, 2, 5, 12]);
    expect(isRetired(done)).toBe(true);
    expect(isDue(done, at(31) * 2)).toBe(false);
  });
  it("counts the days from when it was solved, not from when it was due", () => expect(solveOn([1, 20]).due).toBe(at(23, 0)));
  it("goes by the calendar, so one solved late is ready the next morning and not before midnight", () => {
    const late = answered(undefined, true, at(3, 23, 50));
    expect(isDue(late, at(3, 23, 59))).toBe(false);
    expect(isDue(late, at(4, 0, 0))).toBe(true);
  });
  it("sends a wrong answer back to the start, where it can be done again at once", () => {
    const wrong = answered(solveOn([1, 2, 5]), false, at(12));
    expect(wrong).toMatchObject({ solved: 0, due: at(12) });
    expect(answered(wrong, true, at(12)).due).toBe(at(13, 0));
  });
  it("has a new puzzle ready", () => expect(isDue(undefined, at(1))).toBe(true));
});

const line = (cp: number, ...pv: string[]): Line => ({ cp, mate: null, pv });
/** An engine that gives these lines for every search, and remembers what it was asked. */
function fakeEngine(...lines: Line[]) {
  const asked: { position: Position; options: SearchOptions }[] = [];
  const engine = { newGame: async () => {}, search: async (position: Position, options: SearchOptions) => (asked.push({ position, options }), lines) };
  return { engine: engine as unknown as Engine, asked };
}
/** A review where the moves at these half-moves lost this much, and the rest are the engine's choice. */
function reviewOf(game: Game, losses: Record<number, number>, winBefore = 60): GameReview {
  const moves = game.moves.map((move, ply) => {
    const loss = losses[ply] ?? 0;
    const played = line(0, uci(move));
    return {
      ply, color: move.color, san: move.san, uci: uci(move), winBefore, winAfter: winBefore - loss, loss,
      grade: gradeFor(loss, !loss), label: null, best: loss ? line(0, uci(new Chess(move.before).moves({ verbose: true })[0]!)) : played, played,
    };
  });
  return {
    engine: ENGINE.version, depth: DEPTH.quick, checkedGreat: false, moves, whiteWin: Array(moves.length + 1).fill(50),
    accuracy: { white: 50, black: 50 }, opening: { plies: 0, name: null, family: null },
  };
}

describe("finding puzzles", () => {
  const game = parseGame("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6");
  it("looks at my mistakes and blunders only, with two lines at depth 14 and the moves so far", async () => {
    const { engine, asked } = fakeEngine(line(300, "a2a3"), line(0, "b2b3"));
    const { found, side } = await findPuzzles(game, reviewOf(game, { 0: 9.9, 1: 30, 2: 10, 4: 25 }), "w", engine);
    expect(asked.map(({ position }) => position.moves)).toEqual([["e2e4", "e7e5"], ["e2e4", "e7e5", "g1f3", "b8c6"]]);
    expect(asked[0]!.options).toMatchObject({ depth: 14, multiPv: 2 });
    expect({ side, plies: found.map(({ ply }) => ply) }).toEqual({ side: "w", plies: [2, 4] });
  });
  it("needs the best move to be 10 or more ahead of the second", async () => {
    const review = reviewOf(game, { 2: 30 });
    // 110 is a win chance of 59.99 and 111 is 60.08, against 50.
    const found = async (...lines: Line[]) => (await findPuzzles(game, review, "w", fakeEngine(...lines).engine)).found.length;
    expect(await found(line(110, "a2a3"), line(0, "b2b3"))).toBe(0);
    expect(await found(line(111, "a2a3"), line(0, "b2b3"))).toBe(1);
  });
  it("isn't one when there is a single legal move, or when the best move is the one I played", async () => {
    const review = reviewOf(game, { 2: 30 });
    expect((await findPuzzles(game, review, "w", fakeEngine(line(300, "a2a3")).engine)).found).toEqual([]);
    expect((await findPuzzles(game, review, "w", fakeEngine(line(300, "g1f3"), line(0, "a2a3")).engine)).found).toEqual([]);
  });

  describe("with the real engine", () => {
    let engine: Engine;
    beforeAll(async () => void (engine = await startNodeEngine()));
    afterAll(() => engine.close());

    it("makes a missed mate a puzzle, and accepts only the mate", async () => {
      const game = parseGame("1. f3 e5 2. g4 d6");
      const review = await analyzeGame(game, engine, { depth: DEPTH.quick });
      const { found } = await findPuzzles(game, review, "b", engine);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ ply: 3, best: { mate: 1, pv: ["d8h4"] } });
      expect((await judge(game, found[0]!, "d8h4", engine)).loss).toBeLessThan(2);
      expect((await judge(game, found[0]!, "d7d6", engine)).loss).toBeGreaterThan(20);
    });
    it("leaves out a blunder with more than one good answer", async () => {
      // 3... Nf6 allows mate, but both Qe7 and g6 stop it.
      const game = parseGame("1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#");
      const review = await analyzeGame(game, engine, { depth: DEPTH.quick });
      expect(review.moves[5]!.grade).toBe("blunder");
      expect((await findPuzzles(game, review, "b", engine)).found).toEqual([]);
    });
  });
});

describe("the queue", () => {
  const game = parseGame("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7");
  const source = (id: string, endedAt: number, losses: Record<number, number>, practice?: Record<number, Progress>, side: Color = "w") => ({
    facts: { ...gameFacts(id, game, reviewOf(game, losses), side), family: "Ruy Lopez Opening" } as GameFacts,
    found: Object.keys(losses).map((ply): FoundPuzzle => ({ ply: Number(ply), best: line(0, "a2a3") })),
    practice, endedAt,
  });
  const keys = (puzzles: Puzzle[]) => puzzles.map(({ key }) => key);

  it("starts with what's coming back, then the worst of each game with the latest first, then today's wrong ones", () => {
    const puzzles = listPuzzles([
      source("old", 1, { 0: 12, 2: 30, 4: 20 }, { 4: { solved: 1, due: at(9, 0), last: at(8) } }),
      source("new", 2, { 0: 15, 2: 11, 4: 40, 6: 13 }, {
        0: { solved: 2, due: at(12, 0), last: at(9) }, 2: { solved: 0, due: at(10, 9), last: at(10, 9) }, 6: { solved: 0, due: at(8), last: at(8) },
      }),
    ]);
    expect(keys(queueOf(puzzles, at(10)))).toEqual(["new 6", "old 4", "new 4", "old 2", "old 0", "new 2"]);
    expect(standingOf(puzzles, at(10))).toEqual({ due: 6, later: 1, retired: 0, next: { at: at(12, 0), count: 1 } });
    // A day later the wrong one is back in front.
    expect(keys(queueOf(puzzles, at(11))).slice(0, 3)).toEqual(["new 6", "old 4", "new 2"]);
  });

  it("keeps a game's order as its puzzles get solved, so the next one isn't from the same game", () => {
    const later: Progress = { solved: 1, due: at(11, 0), last: at(10) };
    const puzzles = listPuzzles([source("a", 2, { 0: 30, 2: 20 }, { 0: later }), source("b", 1, { 0: 15 })]);
    expect(keys(queueOf(puzzles, at(10)))).toEqual(["b 0", "a 2"]);
  });

  it("has the same moves in each group as the patterns page", () => {
    const winning = parseGame('[Result "0-1"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7');
    const facts = [
      gameFacts("lost", winning, reviewOf(winning, { 4: 12, 6: 30, 8: 11 }, 88), "w"),
      gameFacts("far ahead", game, reviewOf(game, { 0: 25 }, 95), "w"),
      gameFacts("even", game, reviewOf(game, { 1: 25, 5: 14 }), "b"),
    ].map((facts) => ({ ...facts, family: "Ruy Lopez Opening" }));
    const puzzles = listPuzzles(facts.map((facts) => ({
      facts, endedAt: 0, found: facts.moves.filter(({ mistake }) => mistake).map(({ ply }) => ({ ply, best: line(0, "a2a3") })),
    })));
    const patterns = findPatterns(facts);
    const listed = (moves: GameFacts["moves"]) => moves.filter(({ mistake }) => mistake).map(({ gameId, ply }) => `${gameId} ${ply}`).sort();
    const chosen = (pattern: Parameters<typeof matches>[1]) => keys(puzzles.filter((puzzle) => matches(puzzle, pattern))).sort();
    for (const { phase, group } of patterns.phases) expect(chosen({ by: "phase", phase })).toEqual(listed(group.moves));
    for (const { family, side, moves } of patterns.openings) expect(chosen({ by: "opening", family, side })).toEqual(listed(moves));
    for (const { group, moves, types } of patterns.mistakes) {
      expect(chosen({ by: "group", group })).toEqual(listed(moves));
      for (const { type, moves } of types) expect(chosen({ by: "mistake", mistake: type })).toEqual(listed(moves));
    }
    expect(chosen({ by: "slip" })).toEqual(["lost 6"]);
    expect(chosen(null)).toHaveLength(6);
  });
});

describe("puzzles in the library", () => {
  const uuid = (n: number) => `00000000-0000-11f0-a9ba-${String(n).padStart(12, "0")}`;
  const pgn = (n: number) => `[White "Alice"]\n[Black "bob"]\n[Link "https://www.chess.com/game/live/${uuid(n)}"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O`;
  /** Reviewed games in which each side blundered once: White at half-move 2 and Black at 5. */
  const filled = async (n: number) => {
    const store = new MemoryStore();
    for (let i = 1; i <= n; i++) {
      await store.addGames([{ id: uuid(i), pgn: pgn(i), kind: "blitz", endedAt: i, plies: 9, results: {} }]);
      await store.saveReview(uuid(i), reviewOf(parseGame(pgn(i)), { 2: 25, 5: 25 }));
    }
    return store;
  };
  const openLibrary = (store: MemoryStore, options: Partial<LibraryOptions> = {}, names = ["bob"]) =>
    new Library({ openStore: async () => store, startEngine: () => startScriptedEngine({ second: -300 }), engines: 2, readNames: () => names, saveNames: (next) => (names = next), ...options });
  const looked = (library: Library, count: number) =>
    vi.waitFor(() => {
      const { games } = library.getState();
      expect(games).toHaveLength(count);
      expect(games.filter(needsPuzzles)).toEqual([]);
    }, 5000);
  const pliesOf = (games: SavedGame[]) => games.map(({ puzzles }) => puzzles?.found.map(({ ply }) => ply));

  it("finds them once for every reviewed game, and never again after reopening", async () => {
    const store = await filled(5);
    await looked(openLibrary(store), 5);
    expect(pliesOf(await store.games())).toEqual(Array(5).fill([5]));
    await looked(openLibrary(store, { startEngine: () => Promise.reject(new Error("nothing should be searched")) }), 5);
  });

  it("looks again when I turn out to be the other side", async () => {
    const store = await filled(1);
    const library = openLibrary(store);
    await looked(library, 1);
    library.setUsernames(["Alice"]);
    await looked(library, 1);
    expect(pliesOf(await store.games())).toEqual([[2]]);
  });

  // With more engines, a free one starts on puzzles while the last reviews finish.
  it("reviews every game before looking for puzzles in any", async () => {
    const store = await filled(3);
    await store.addGames([{ id: uuid(9), pgn: pgn(9), kind: "blitz", endedAt: 0, plies: 9, results: {} }]);
    const library = openLibrary(store, { engines: 1 });
    const order: string[] = [];
    library.subscribe(() => {
      const games = library.getState().games;
      if (games.some(({ saved }) => saved.puzzles)) order.push(games.every(({ saved }) => saved.results[DEPTH.quick]) ? "reviewed" : "too early");
    });
    await looked(library, 4);
    expect(new Set(order)).toEqual(new Set(["reviewed"]));
  });

  it("gives up on a game that breaks the engine twice, without touching its review", async () => {
    const store = await filled(2);
    let crashes = 0;
    const onSearch = (moves: string[]) => { if (moves.length === 5 && crashes < 2) { crashes++; throw new Error("out of memory"); } };
    const library = openLibrary(store, { engines: 1, startEngine: () => startScriptedEngine({ second: -300, onSearch }) });
    await looked(library, 2);
    const games = library.getState().games.map(({ saved }) => saved);
    expect(games.map(({ puzzles }) => puzzles!.problem ?? null).sort()).toEqual(["The engine stopped: out of memory", null]);
    expect(games.every(({ problem }) => !problem)).toBe(true);
  });

  it("saves answers, tells other tabs, and carries them over in a backup without losing newer ones", async () => {
    const store = await filled(2);
    const sent: unknown[] = [];
    const library = openLibrary(store, { channel: { postMessage: (message) => void sent.push(message), onmessage: null } });
    await looked(library, 2);
    sent.length = 0;
    await library.practise(uuid(1), 5, true);
    await library.practise(uuid(2), 5, false);
    expect(sent).toEqual([{ type: "game", id: uuid(1) }, { type: "game", id: uuid(2) }]);
    expect((await store.game(uuid(1)))!.practice![5]).toMatchObject({ solved: 1 });
    const backup = await (await library.makeBackup()).text();

    const other = new MemoryStore();
    await openLibrary(other, { startEngine: () => Promise.reject(new Error("nothing should be searched")) }).restore(backup);
    const byId = (games: SavedGame[]) => games.sort((a, b) => a.id.localeCompare(b.id));
    expect(byId(await other.games())).toEqual(byId(await store.games()));

    await library.practise(uuid(1), 5, false);
    await library.restore(backup);
    expect((await store.game(uuid(1)))!.practice![5]).toMatchObject({ solved: 0 });
    const damaged = JSON.parse(backup);
    damaged.games[0].practice = { 5: { solved: "once" } };
    await expect(library.restore(JSON.stringify(damaged))).rejects.toThrow("damaged");
  });
});

// Checks the engine and grading at depth 14. Each game gets its own engine.
import { beforeAll, describe, expect, it } from "vitest";
import { analyzeGame, type GameReview, relabel } from "../src/analysis/analyze.ts";
import { DEPTH, LABEL_RULES } from "../src/analysis/constants.ts";
import { parseGame } from "../src/analysis/game.ts";
import { GAMES } from "./helpers/games.ts";
import { startNodeEngine } from "./helpers/nodeEngine.ts";

type Name = keyof typeof GAMES;
const reviews = {} as Record<Name, GameReview>;

beforeAll(async () => {
  await Promise.all(
    (Object.keys(GAMES) as Name[]).map(async (name) => {
      const engine = await startNodeEngine();
      try {
        reviews[name] = await analyzeGame(parseGame(GAMES[name]), engine, { depth: DEPTH.quick, checkGreat: true });
      } finally {
        engine.close();
      }
    }),
  );
}, 120_000);

const FAMOUS: Name[] = ["opera", "immortal", "evergreen"];

/** Finds a move written the usual way, such as "8. Nh4" or "11...cxb5". */
function moveAt(name: Name, text: string) {
  const [, number, dots, san] = text.match(/^(\d+)(\.+)\s*(\S+)$/)!;
  const move = reviews[name].moves[(Number(number) - 1) * 2 + (dots === "..." ? 1 : 0)]!;
  expect(move.san).toBe(san);
  return move;
}

const written = (name: Name, label: string) =>
  reviews[name].moves
    .filter((m) => m.label === label)
    .map((m) => `${name} ${Math.floor(m.ply / 2) + 1}${m.ply % 2 ? "..." : ". "}${m.san}`);

describe("grading at depth 14", () => {
  it("finds at least nine of the ten known errors", () => {
    const known: [Name, string][] = [
      ["immortal", "8. Nh4"], ["immortal", "10. g4"], ["immortal", "11...cxb5"], ["immortal", "18. Bd6"],
      ["immortal", "18...Bxg1"], ["immortal", "20...Na6"], ["evergreen", "11...b5"], ["evergreen", "15...Qf5"],
      ["evergreen", "17. Nf6+"], ["evergreen", "19...Qxf3"],
    ];
    const found = known.filter(([name, text]) => ["mistake", "blunder"].includes(moveAt(name, text).grade));
    expect(found.length).toBeGreaterThanOrEqual(9);
  });

  it("calls exactly two moves Brilliant", () =>
    expect(FAMOUS.flatMap((name) => written(name, "brilliant"))).toEqual(["opera 10. Nxb5", "immortal 11. Rg1"]));

  it("calls the same moves Great as chess.com, give or take a few", () => {
    // Read from chess.com's own reviews of these games on 2026-12-25.
    const theirs = [
      "opera 7. Qb3", "immortal 9. Nf5", "immortal 11. Rg1", "immortal 12. h4", "immortal 13. h5", "immortal 14. Qf3", "immortal 16. Nc3",
      "immortal 20. Ke2", "evergreen 8...Qf6", "evergreen 10...Nge7", "evergreen 13. Qa4", "evergreen 18...Rg8", "evergreen 20. Rxe7+",
      "evergreen 22. Bf5+", "evergreen 23. Bd7+",
    ];
    const ours = FAMOUS.flatMap((name) => written(name, "great"));
    const shared = ours.filter((move) => theirs.includes(move));
    expect(shared.length, ours.join(", ")).toBeGreaterThanOrEqual(10);
    expect(ours.length - shared.length, ours.join(", ")).toBeLessThanOrEqual(2);
  });

  it("calls a reply that turns the game Great, even at 100%", async () => {
    const engine = await startNodeEngine();
    const review = await analyzeGame(parseGame("1. f3 e5 2. a3 d5 3. g4 Qh4#"), engine, { depth: DEPTH.quick, checkGreat: true });
    engine.close();
    expect(review.moves.map((m) => m.label).at(-1)).toBe("great");
  });

  it("redoes the labels of a review saved under older rules, and nothing else", async () => {
    const { labelRules, ...now } = reviews.immortal;
    expect(labelRules).toBe(LABEL_RULES);
    const old = { ...now, checkedGreat: false, moves: now.moves.map((move, ply) => ({ ...move, label: ply === 0 ? ("great" as const) : null })) };
    const engine = await startNodeEngine();
    const redone = await relabel(parseGame(GAMES.immortal), old, engine);
    engine.close();
    // A move right at the limit can go either way, because a new review's engine still remembers its main searches.
    const greats = (review: GameReview) => review.moves.filter((m) => m.label === "great").map((m) => m.ply);
    const without = (review: GameReview) => ({ ...review, moves: review.moves.map((m) => (m.label === "great" ? { ...m, label: null } : m)) });
    expect(without(redone)).toEqual(without(reviews.immortal));
    expect(greats(redone)).not.toContain(0);
    expect(greats(redone).filter((ply) => greats(reviews.immortal).includes(ply)).length).toBeGreaterThanOrEqual(4);
  });

  it.each([["opera", 7], ["immortal", 8], ["evergreen", 14]] as const)("labels %i half-moves of %s as Book", (name, plies) =>
    expect(reviews[name].moves.map((m) => m.label === "book").lastIndexOf(true) + 1).toBe(plies));

  it.each(FAMOUS)("gives White the higher accuracy in %s", (name) =>
    expect(reviews[name].accuracy.white!).toBeGreaterThan(reviews[name].accuracy.black!));

  it("charges the third repetition but not the first repeat", () => {
    expect(moveAt("repetition", "13. Qf5").grade).toBe("blunder");
    expect(moveAt("repetition", "11. Qf5").grade).not.toBe("blunder");
  });
});

// The engine checks from step 2 of SPEC.md, at depth 14. Each game gets its own engine.
import { beforeAll, describe, expect, it } from "vitest";
import { analyzeGame, type GameReview } from "../src/analysis/analyze.ts";
import { DEPTH } from "../src/analysis/constants.ts";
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

  it("calls between 3 and 8 of the 125 moves Great", () => {
    expect(FAMOUS.reduce((sum, name) => sum + reviews[name].moves.length, 0)).toBe(125);
    const great = FAMOUS.flatMap((name) => written(name, "great"));
    expect(great.length, great.join(", ")).toBeGreaterThanOrEqual(3);
    expect(great.length, great.join(", ")).toBeLessThanOrEqual(8);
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

import { describe, expect, it } from "vitest";
import { gameAccuracy, moveAccuracy } from "../src/analysis/accuracy.ts";
import { gradeFor } from "../src/analysis/analyze.ts";
import { winChance } from "../src/analysis/winChance.ts";

describe("win chance", () => {
  it.each([
    [0, 50],
    [100, 59.1],
    [300, 75.11],
    [-300, 24.89],
    [1000, 97.54],
    [5000, 97.54],
  ])("%i centipawns is %f", (cp, win) => expect(winChance(cp)).toBeCloseTo(win, 2));
});

describe("accuracy", () => {
  it("scores single moves", () => {
    expect(moveAccuracy(0)).toBe(100);
    expect(moveAccuracy(10)).toBeCloseTo(64.58, 2);
    expect(moveAccuracy(20)).toBeCloseTo(41.02, 2);
    expect(moveAccuracy(100)).toBe(0);
  });

  it("scores the worked example in the spec", () => {
    const before = [50, 50, 52, 48, 55, 45, 55, 60, 40, 60, 58, 42, 70, 30, 72, 28, 75, 25, 80, 20];
    const loss = [0, 1, 0, 3, 0, 6, 15, 0, 0, 2, 0, 12, 0, 0, 1, 0, 0, 4, 0, 25];
    const whiteWin = [...before, ...before].map((win, ply) => (ply % 2 ? 100 - win : win));
    const { white, black } = gameAccuracy([...whiteWin, 95], [...loss, ...loss]);
    expect(white).toBeCloseTo(91.76, 2);
    expect(black).toBeCloseTo(75.61, 2);
  });

  it("copes with games of zero, one and two half-moves", () => {
    expect(gameAccuracy([50], [])).toEqual({ white: null, black: null });
    expect(gameAccuracy([50, 52], [0])).toEqual({ white: 100, black: null });
    expect(gameAccuracy([50, 52, 50], [0, 0])).toEqual({ white: 100, black: 100 });
  });
});

describe("base grade", () => {
  it.each([
    [0, true, "best"],
    [0, false, "excellent"],
    [1.99, false, "excellent"],
    [2, false, "good"],
    [5, false, "inaccuracy"],
    [10, false, "mistake"],
    [19.99, false, "mistake"],
    [20, false, "blunder"],
  ] as const)("a loss of %f (engine's choice: %s) is %s", (loss, isBest, grade) =>
    expect(gradeFor(loss, isBest)).toBe(grade));
});

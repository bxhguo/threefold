import { describe, expect, it } from "vitest";
import { adjustForRating, gameAccuracy } from "../src/analysis/accuracy.ts";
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
  it("falls as the average loss grows", () => {
    expect(gameAccuracy([0, 5, 0, 15]).white).toBe(100);
    expect(gameAccuracy([0, 5, 0, 15]).black).toBeCloseTo(43.6, 2);
  });

  it("scores the worked example in the spec", () => {
    const loss = [0, 1, 0, 3, 0, 6, 15, 0, 0, 2, 0, 12, 0, 0, 1, 0, 0, 4, 0, 25];
    const { white, black } = gameAccuracy([...loss, ...loss]);
    expect(white).toBeCloseTo(87.56, 2);
    expect(black).toBeCloseTo(64.41, 2);
  });

  it("gives the right player the score when Black moved first", () =>
    expect(gameAccuracy([10, 0], "b")).toEqual({ white: 100, black: gameAccuracy([10]).white }));

  it("copes with games of zero, one and two half-moves", () => {
    expect(gameAccuracy([])).toEqual({ white: null, black: null });
    expect(gameAccuracy([0])).toEqual({ white: 100, black: null });
    expect(gameAccuracy([0, 0])).toEqual({ white: 100, black: 100 });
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

describe("adjusting accuracy for rating", () => {
  it("is kinder to lower ratings, and leaves players without one alone", () => {
    expect(adjustForRating(60, "?")).toBe(60);
    expect(adjustForRating(60, undefined)).toBe(60);
    expect(adjustForRating(60, 320)).toBeCloseTo(60);
    expect(adjustForRating(60, "200")).toBeCloseTo(62.8, 1);
    expect(adjustForRating(60, 1000)).toBeCloseTo(52.6, 1);
  });
  it("doesn't guess past the ratings it was fitted to", () => {
    expect(adjustForRating(60, 2800)).toBe(adjustForRating(60, 1250));
    expect(adjustForRating(60, 50)).toBe(adjustForRating(60, 100));
  });
  it("keeps the ends of the scale", () => expect([adjustForRating(100, 900), adjustForRating(0, 900)]).toEqual([100, 0]));
});

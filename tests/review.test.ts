import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { parseGame } from "../src/analysis/game.ts";
import { loadGame } from "../src/analysis/loadGame.ts";
import {
  describeDate, describeOpening, describeResult, describeTimeControl, findSide, outcomeFor, readHeaders, splitGames, startingClock,
} from "../src/analysis/pgnFile.ts";
import { deservesBetterMove, type Judged, reasonFor } from "../src/analysis/reasons.ts";
import { winChance } from "../src/analysis/winChance.ts";

const ONE = `[Event "Live Chess"]
[White "Alice"]
[Black "bob"]
[Result "1-0"]
[TimeControl "180+2"]
[Termination "Alice won by checkmate"]
[Date "2026.12.24"]
[ECOUrl "https://www.chess.com/openings/Queens-Pawn-Opening-Zukertort-Variation-2...d5"]

1. e4 {[%clk 0:02:59.7]} 1... e5 {[%clk 1:02:07]} 2. Nf3 1-0`;

describe("PGN files", () => {
  it("splits a month at each [Event line", () => {
    expect(splitGames(`\uFEFF${ONE}\r\n\r\n${ONE.replace("Alice", "Carol")}\n`)).toHaveLength(2);
    expect(splitGames(ONE)).toEqual([ONE]);
    expect(splitGames("1. e4 e5")).toEqual(["1. e4 e5"]);
    expect(splitGames("  \n")).toEqual([]);
  });

  it("does not split at EventDate or inside comments", () =>
    expect(splitGames(ONE.replace("[Date", '[EventDate "2026.12.24"]\n[Date').replace("%clk 1", 'see [Event "x"] %clk 1'))).toHaveLength(1));

  it("reads every game it splits", () => {
    for (const pgn of splitGames(`${ONE}\n\n${ONE}`)) expect(parseGame(pgn).moves).toHaveLength(3);
  });

  it("reads the clocks, and leaves gaps where there are none", () => {
    expect(parseGame(ONE).clocks).toEqual([179.7, 3727, null]);
    expect(startingClock("180+2")).toBe(180);
    expect(startingClock("1/259200")).toBeNull();
  });

  it("works out my side from any of my names, whatever the case", () => {
    const headers = readHeaders(ONE);
    expect(findSide(headers, ["BOB"])).toBe("b");
    expect(findSide(headers, ["old-name", "alice "])).toBe("w");
    expect(findSide(headers, ["carol"])).toBeNull();
    expect(findSide(headers, [])).toBeNull();
    expect(findSide(headers, ["alice", "bob"])).toBeNull();
  });

  it("describes a game", () => {
    const headers = readHeaders(ONE);
    expect(describeTimeControl(headers.TimeControl)).toBe("Blitz 3+2");
    expect(["60", "600+5", "900+10", "30", "1/259200", "-", undefined].map(describeTimeControl)).toEqual([
      "Bullet 1+0", "Rapid 10+5", "Rapid 15+10", "Bullet 30s+0", "Daily", null, null,
    ]);
    expect(describeDate(headers)).toBe("24 December 2026");
    expect(describeDate(headers, true)).toBe("24 Dec");
    expect(describeDate({ Date: "????.??.??" })).toBeNull();
    expect(describeResult(headers)).toBe("White won by checkmate");
    expect(describeResult({ Result: "1/2-1/2", Termination: "Game drawn by repetition" })).toBe("Draw by repetition");
    expect(describeResult({ Result: "0-1", Termination: "Normal" })).toBe("Black won");
    expect(describeOpening(headers)).toBe("Queen's Pawn Opening");
    expect(describeOpening({})).toBeNull();
    expect(outcomeFor("b", headers)).toBe("Lost");
    expect(outcomeFor("w", headers)).toBe("Won");
  });
});

/** Plays a move and explains it against a better one. Scores are for the mover. */
function explain(fen: string, san: string, best: Partial<Judged["best"]> & { pv: string[] }, played: { cp: number; mate?: number; reply?: string }) {
  const move = new Chess(fen).move(san);
  const bestLine = { cp: 0, mate: null, ...best };
  const loss = Math.max(0, winChance(bestLine.cp) - winChance(played.cp));
  const line = { cp: played.cp, mate: played.mate ?? null, pv: [move.from + move.to, ...(played.reply ? [played.reply] : [])] };
  return { text: reasonFor(move, { loss, best: bestLine, played: line }, "your"), shown: deservesBetterMove({ loss, best: bestLine, played: line }) };
}

describe("loading a pasted game", () => {
  const error = (pgn: string) => { const result = loadGame(pgn); return "error" in result ? result.error : null; };

  it("accepts a full PGN and a bare move list", () => {
    expect(error(ONE)).toBeNull();
    expect(error("1. e4 e5 2. Nf3")).toBeNull();
  });

  it("says what is wrong with anything else", () => {
    expect(error("hello there")).toContain("doesn't look like a PGN");
    expect(error("1. e4 e5 2. Ke3")).toContain("Ke3");
    expect(error('[Event "x"]\n\n*')).toContain("no moves");
    expect(error(`[Variant "Chess960"]\n${ONE}`)).toContain("Chess960");
  });
});

describe("reasons", () => {
  const backRank = "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1";

  it("points out a missed checkmate, even in a won position", () => {
    expect(explain(backRank, "h3", { cp: 1000, mate: 1, pv: ["a1a8"] }, { cp: 900 }).text).toBe("Missed Ra8, which is checkmate.");
    expect(explain(backRank, "h3", { cp: 1000, mate: 2, pv: ["a1a7"] }, { cp: 100 }).text).toBe("Missed Ra7, which forces mate in 2.");
  });

  it("stays quiet about a long mate when the move played still wins", () =>
    expect(explain(backRank, "h3", { cp: 1000, mate: 9, pv: ["a1a7"] }, { cp: 950 })).toEqual({ text: null, shown: false }));

  it("points out a mate the move allowed", () => {
    const fen = "r5k1/5ppp/8/8/8/2P5/5PPP/6K1 w - - 0 1";
    expect(explain(fen, "c4", { cp: 0, pv: ["g2g3"] }, { cp: -1000, mate: -1, reply: "a8a1" }).text).toBe("Allows Ra1, which is checkmate.");
    expect(explain(fen, "c4", { cp: 0, pv: ["g2g3"] }, { cp: -1000, mate: -4, reply: "a8a2" }).text).toBe("Allows a forced mate in 4.");
  });

  it("points out a piece left to be taken, but only if the engine takes it", () => {
    const fen = "3rk3/8/8/8/8/8/8/1N4K1 w - - 0 1";
    expect(explain(fen, "Nd2", { cp: 0, pv: ["b1c3"] }, { cp: -500, reply: "d8d2" }).text).toBe("Leaves your knight on d2 to be taken.");
    expect(explain(fen, "Nd2", { cp: 0, pv: ["b1c3"] }, { cp: -500, reply: "e8e7" }).text).toBeNull();
  });

  it("points out a missed capture", () => {
    const fen = "4k3/8/8/3n4/8/8/8/3R2K1 w - - 0 1";
    expect(explain(fen, "Kf2", { cp: 500, pv: ["d1d5"] }, { cp: 0 }).text).toBe("Missed Rxd5, which wins a knight.");
  });

  it("doesn't claim a missed capture when the same piece was taken another way", () => {
    const fen = "4k3/8/8/3n4/8/1B6/8/3R2K1 w - - 0 1";
    expect(explain(fen, "Rxd5", { cp: 500, pv: ["b3d5"] }, { cp: 300 }).text).toBeNull();
  });

  it("says nothing about good moves", () =>
    expect(explain(backRank, "h3", { cp: 50, pv: ["g2g3"] }, { cp: 40 })).toEqual({ text: null, shown: false }));
});

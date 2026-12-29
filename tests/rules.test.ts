import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { isTurningPoint, type MoveReview } from "../src/analysis/analyze.ts";
import { findOpening } from "../src/analysis/book.ts";
import { captureCheck } from "../src/analysis/captureCheck.ts";
import { gameKey, parseGame } from "../src/analysis/game.ts";
import { couldBeOnlyGoodMove, isBook, isMiss, isOnlyGoodMove, isRecapture, type MoveFacts, turnedGame } from "../src/analysis/labels.ts";
import { parseInfo } from "../src/engine/engine.ts";
import { GAMES } from "./helpers/games.ts";

const openingOf = (pgn: string) => findOpening(parseGame(pgn).moves.map((m) => m.after));

/** Plays a move and runs the capture check on what it left. */
function checkAfter(fen: string, san: string): number {
  const chess = new Chess(fen);
  const move = chess.move(san);
  return captureCheck(chess, move);
}

describe("openings set", () => {
  it.each([
    ["opera", 7],
    ["immortal", 8],
    ["evergreen", 14],
  ] as const)("%s stays in book for %i half-moves", (game, plies) => expect(openingOf(GAMES[game]).plies).toBe(plies));

  it("names the opening and its family", () => {
    const opening = openingOf("1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be2 e5");
    expect(opening.family).toBe("Sicilian Defense");
    expect(opening.name).toContain("Najdorf");
    expect(opening.plies).toBe(12);
  });
});

describe("capture check", () => {
  it("is 0 when nothing can be taken", () => expect(checkAfter("4k3/8/8/8/8/8/8/R3K3 w - - 0 1", "Ra2")).toBe(0));
  it("is 0 for an even trade", () => expect(checkAfter("3rk3/8/8/8/8/8/8/R3K3 w - - 0 1", "Rd1")).toBe(0));
  it("counts a queen left to a rook", () => expect(checkAfter("3rk3/8/8/8/8/8/8/Q5K1 w - - 0 1", "Qd4")).toBe(9));
  it("subtracts the recapture", () => expect(checkAfter("3rk3/8/8/8/8/4P3/8/Q5K1 w - - 0 1", "Qd4")).toBe(4));
  it("subtracts what the move captured", () => expect(checkAfter("3rk3/8/8/8/3n4/8/8/Q5K1 w - - 0 1", "Qxd4")).toBe(6));
  it("subtracts what a promotion gained", () => {
    // The knight on f5 can be taken either way, but the new queen is worth more than it.
    const fen = "8/7P/6p1/k4N2/8/8/8/6K1 w - - 0 1";
    expect(checkAfter(fen, "Kg2")).toBe(3);
    expect(checkAfter(fen, "h8=Q")).toBe(3 - 8);
    expect(checkAfter(fen, "h8=N")).toBe(3 - 2);
  });
  it("stops a side that would lose material", () => {
    // A defended knight attacked only by a rook: taking it loses the exchange.
    expect(checkAfter("3rk3/8/8/8/8/2P5/8/1N4K1 w - - 0 1", "Nd2")).toBe(3);
    expect(checkAfter("3rk3/8/8/8/8/2P2N2/8/6K1 w - - 0 1", "Nd4")).toBe(0);
  });
  it("ignores a pinned attacker", () => {
    // The knight on e7 can't take on f5, because it shields its king from the rook on e1.
    expect(checkAfter("4k3/4n3/8/8/8/2B5/8/4RQK1 w - - 0 1", "Qf5")).toBe(0);
  });
});

describe("labels", () => {
  const facts = (over: Partial<MoveFacts>): MoveFacts => ({
    move: parseGame("1. e4").moves[0]!,
    previous: undefined,
    previousLoss: 0,
    legalMoves: 20,
    inBook: false,
    loss: 0,
    winBefore: 50,
    winAfter: 50,
    ...over,
  });

  it("keeps gambits in book and leaves blunders out", () => {
    expect(isBook(facts({ inBook: true, loss: 7 }))).toBe(true);
    expect(isBook(facts({ inBook: true, loss: 11 }))).toBe(false);
  });

  it("needs every Miss condition", () => {
    const miss = { previousLoss: 12, winBefore: 70, loss: 20, winAfter: 50 };
    expect(isMiss(facts(miss))).toBe(true);
    expect(isMiss(facts({ ...miss, previousLoss: 9 }))).toBe(false);
    expect(isMiss(facts({ ...miss, winBefore: 59 }))).toBe(false);
    expect(isMiss(facts({ ...miss, winAfter: 56 }))).toBe(false);
  });

  it("needs every other move to be a mistake for the only good move", () => {
    expect(isOnlyGoodMove(70, 60)).toBe(true);
    expect(isOnlyGoodMove(70, 61)).toBe(false);
    const good = { loss: 1, winBefore: 50, winAfter: 49 };
    expect(couldBeOnlyGoodMove(facts(good))).toBe(true);
    expect(couldBeOnlyGoodMove(facts({ ...good, loss: 2 }))).toBe(false);
    // Already won, and lost either way.
    expect(couldBeOnlyGoodMove(facts({ ...good, winBefore: 90, winAfter: 90 }))).toBe(false);
    expect(couldBeOnlyGoodMove(facts({ ...good, winBefore: 34, winAfter: 34 }))).toBe(false);
  });

  it("rules out taking back for Great, but not other captures, checks or rescues", () => {
    const last = (pgn: string) => {
      const { moves } = parseGame(pgn);
      return isRecapture(moves.at(-1)!, moves.at(-2));
    };
    expect(last("1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Nxd4")).toBe(true);
    expect(last("1. e4 e5 2. Nf3 Nc6 3. d4 exd4")).toBe(false);
    expect(last("1. e4 e5 2. Bc4 Qh4 3. d3 Qxf2+ 4. Kxf2")).toBe(true);
    expect(last("1. Nf3 e5 2. d3 e4 3. Nd4")).toBe(false);
  });

  /** A slip from `before` to `after`, in the slipping side's win chance, and the best reply to it. */
  const slip = (before: number, after: number, reply: Partial<MoveReview> = {}) =>
    [
      { winBefore: before, winAfter: after, loss: before - after, grade: "mistake", label: null },
      { winBefore: 100 - after, winAfter: 100 - after, loss: 0, grade: "best", label: null, ...reply },
    ] as MoveReview[];

  it("calls the best reply Great when it turns the game after a slip", () => {
    expect(turnedGame(slip(50, 30), 1)).toEqual({ from: 50, to: 70 });
    expect(turnedGame(slip(80, 65), 1)).toEqual({ from: 20, to: 35 });
    // However far ahead it ends up.
    expect(turnedGame(slip(50, 1), 1)).toEqual({ from: 50, to: 99 });
    // Too small a gain, already winning, still losing, not the best reply, and nothing to reply to.
    expect(turnedGame(slip(50, 36), 1)).toBeNull();
    expect(turnedGame(slip(35, 5), 1)).toBeNull();
    expect(turnedGame(slip(95, 66), 1)).toBeNull();
    expect(turnedGame(slip(50, 30, { grade: "excellent" }), 1)).toBeNull();
    expect(turnedGame(slip(50, 30), 0)).toBeNull();
  });
});

describe("game key", () => {
  const link = "https://www.chess.com/game/live/00000000-0000-11f0-a9ba-000000000001";
  const pgn = (headers: string) => `${headers}\n\n1. e4 {[%clk 0:02:59]} 1... e5 {[%clk 0:02:58]} 1-0`;

  it("uses the uuid that ends the Link header", () =>
    expect(gameKey(parseGame(pgn(`[Link "${link}"]`)))).toBe("00000000-0000-11f0-a9ba-000000000001"));

  it("hashes players, date and moves when there is no uuid", () => {
    const headers = '[White "A"]\n[Black "B"]\n[Date "2026.12.24"]';
    const key = gameKey(parseGame(pgn(headers)));
    expect(key).toMatch(/^hash-[0-9a-f]{16}$/);
    expect(gameKey(parseGame(pgn(headers)))).toBe(key);
    expect(gameKey(parseGame(pgn(headers.replace("24", "23"))))).not.toBe(key);
    expect(gameKey(parseGame(pgn(`${headers}\n[Link "https://www.chess.com/game/live/190628857034"]`)))).toBe(key);
  });
});

describe("engine output", () => {
  it("reads scores, mates and bounds", () => {
    expect(parseInfo("info depth 14 seldepth 20 multipv 2 score cp -35 nodes 9 pv e7e5 g1f3")).toEqual({
      index: 1, bound: false, line: { cp: -35, mate: null, pv: ["e7e5", "g1f3"] },
    });
    expect(parseInfo("info depth 14 score mate -3 nodes 9 pv e8e7")?.line).toEqual({ cp: -1000, mate: -3, pv: ["e8e7"] });
    expect(parseInfo("info depth 14 score cp 20 lowerbound nodes 9 pv e2e4")?.bound).toBe(true);
    expect(parseInfo("info depth 14 currmove e2e4 currmovenumber 1")).toBeNull();
  });
});

describe("the moves a graph flags", () => {
  it("flags Brilliant, Great, Miss, Mistake and Blunder, and nothing else", () => {
    for (const grade of ["mistake", "blunder"] as const) {
      expect(isTurningPoint({ grade, label: null })).toBe(true);
      expect(isTurningPoint({ grade, label: "miss" })).toBe(true);
    }
    for (const label of ["brilliant", "great"] as const) expect(isTurningPoint({ grade: "best", label })).toBe(true);
    for (const grade of ["best", "excellent", "good", "inaccuracy"] as const) expect(isTurningPoint({ grade, label: null })).toBe(false);
    for (const label of ["book", "forced"] as const) expect(isTurningPoint({ grade: "best", label })).toBe(false);
  });
});

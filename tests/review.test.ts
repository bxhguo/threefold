import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { parseGame } from "../src/analysis/game.ts";
import { loadGame } from "../src/analysis/loadGame.ts";
import {
  describeDate, describeOpening, describeResult, describeTimeControl, findSide, outcomeFor, readHeaders, splitGames, startingClock,
} from "../src/analysis/pgnFile.ts";
import { explain as explainMove, type Judged } from "../src/analysis/reasons.ts";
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
function explain(fen: string, san: string, best: Partial<Judged["best"]> & { pv: string[] }, played: { cp: number; mate?: number; reply?: string; pv?: string[] }) {
  const move = new Chess(fen).move(san);
  const bestLine = { cp: 0, mate: null, ...best };
  const loss = Math.max(0, winChance(bestLine.cp) - winChance(played.cp));
  const line = { cp: played.cp, mate: played.mate ?? null, pv: played.pv ?? [move.from + move.to, ...(played.reply ? [played.reply] : [])] };
  return explainMove(move, { loss, best: bestLine, played: line }, "your");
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

describe("what was wrong with a move", () => {
  it("points out a mate the move allowed", () => {
    const fen = "r5k1/5ppp/8/8/8/2P5/5PPP/6K1 w - - 0 1";
    expect(explain(fen, "c4", { cp: 0, pv: ["g2g3"] }, { cp: -1000, mate: -1, reply: "a8a1" })).toEqual({
      problem: "Allows Ra1, which is checkmate.",
      why: "g3 stops Ra1, which would be checkmate.",
    });
    expect(explain(fen, "c4", { cp: 0, pv: ["g2g3"] }, { cp: -1000, mate: -4, reply: "a8a2" }).problem).toBe("Allows a forced mate in 4.");
  });

  it("points out a piece left to be taken, but only if the engine takes it", () => {
    const fen = "3rk3/8/8/8/8/8/8/1N4K1 w - - 0 1";
    expect(explain(fen, "Nd2", { cp: 0, pv: ["b1c3"] }, { cp: -500, reply: "d8d2" }).problem).toBe("Leaves your knight on d2 to be taken.");
    expect(explain(fen, "Nd2", { cp: 0, pv: ["b1c3"] }, { cp: -500, reply: "e8e7" }).problem).toBeNull();
  });

  it("names what the engine's line loses", () => {
    const fen = "3rk3/8/8/8/3P4/8/8/4K3 w - - 0 1";
    expect(explain(fen, "Kf1", { cp: 0, pv: ["e1e2"] }, { cp: -300, pv: "e1f1 d8d4".split(" ") }).problem).toBe("Loses a pawn in the next few moves.");
  });

  it("says nothing was wrong with a good move", () =>
    expect(explain("3rk3/8/8/8/3P4/8/8/4K3 w - - 0 1", "Kf1", { cp: 0, pv: ["e1e2"] }, { cp: -10, pv: "e1f1 d8d4".split(" ") }).problem).toBeNull());
});

describe("why the best move is best", () => {
  const backRank = "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1";
  const why = (...of: Parameters<typeof explain>) => explain(...of).why;

  it("puts checkmate first", () => {
    expect(why(backRank, "h3", { cp: 1000, mate: 1, pv: ["a1a8"] }, { cp: 900 })).toBe("Ra8 is checkmate.");
    expect(why(backRank, "h3", { cp: 1000, mate: 2, pv: ["a1a7"] }, { cp: 100 })).toBe("Ra7 forces checkmate in 2.");
    expect(why(backRank, "h3", { cp: 1000, mate: 2, pv: ["a1a7"] }, { cp: 1000, mate: 5 })).toBe("Ra7 mates in 2, instead of 5.");
    expect(why(backRank, "h3", { cp: -1000, mate: -5, pv: ["a1a7"] }, { cp: -1000, mate: -2 })).toBe("Ra7 holds out longer, with mate in 5 instead of 2.");
  });

  it("names a piece that could have been won", () => {
    const fen = "4k3/8/8/3n4/8/8/8/3R2K1 w - - 0 1";
    expect(why(fen, "Kf2", { cp: 500, pv: ["d1d5"] }, { cp: 0 })).toBe("Rxd5 wins a knight.");
    // With a bishop guarding the knight, taking it costs the rook.
    const guarded = "4k3/8/4b3/3n4/8/8/8/3R2K1 w - - 0 1";
    expect(why(guarded, "Kf2", { cp: 0, pv: "d1d5 e6d5".split(" ") }, { cp: -100 })).toBe("Rxd5 takes the knight on d5.");
  });

  it("doesn't call it a reason when the move played took the same piece", () => {
    const fen = "4k3/8/8/3n4/8/1B6/8/3R2K1 w - - 0 1";
    expect(why(fen, "Rxd5", { cp: 500, pv: ["b3d5"] }, { cp: 300 })).toBe("The engine rates Bxd5 2.0 pawns better, but no simple reason stands out.");
  });

  it("finds a fork, but not when a check already hits both", () => {
    const fen = "r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1";
    expect(why(fen, "Nd6+", { cp: 500, pv: ["b5c7"] }, { cp: 0 })).toBe("Nc7 gives check and attacks their rook on a8.");
  });

  it("sees a piece moved or kept out of danger", () => {
    const fen = "4k3/8/8/4p3/3N4/8/8/4K3 w - - 0 1";
    expect(why(fen, "Kf2", { cp: 0, pv: ["d4f3"] }, { cp: -300 })).toBe("Nf3 moves your knight out of danger.");
    expect(why("3rk3/8/8/8/3N4/8/8/4KB2 w - - 0 1", "Bg2", { cp: 0, pv: ["e1d2"] }, { cp: 0 })).not.toContain("safe");
  });

  it("only gives what the played move didn't do", () => {
    const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    expect(why(start, "h3", { cp: 30, pv: ["g1f3"] }, { cp: 0 })).toBe("Nf3 develops your knight.");
    expect(why(start, "Nc3", { cp: 30, pv: ["g1f3"] }, { cp: 0 })).toBe("The engine rates Nf3 0.3 pawns better, a small difference.");
    expect(why(start, "Nc3", { cp: 30, pv: ["g1f3"] }, { cp: 28 })).toBe("The engine rates Nf3 and Nc3 about the same.");
  });

  it("says the best move avoids the problem when that's all it does", () => {
    const fen = "3rk3/8/8/8/8/8/8/1N4K1 w - - 0 1";
    expect(explain(fen, "Nd2", { cp: 0, pv: ["g1f1"] }, { cp: -500, reply: "d8d2" })).toEqual({ problem: "Leaves your knight on d2 to be taken.", why: "Kf1 avoids that." });
  });

  it("looks past a piece that both moves take", () => {
    // Taking with the king leaves the knight on d4 to the queen.
    const fen = "3qk3/8/8/8/3N4/8/8/R2bK3 w - - 0 1";
    const { problem, why } = explain(fen, "Kxd1", { cp: 0, pv: "a1d1 d8e7".split(" ") }, { cp: -500, pv: "e1d1 d8d4 d1c2 e8e7".split(" ") });
    expect(problem).toBe("Leaves your knight on d4 to be taken.");
    expect(why).toBe("Rxd1 keeps your knight on d4 safe.");
  });

  it("doesn't say the same capture twice", () => {
    const fen = "4k3/5p2/8/8/2B1b3/5N2/6P1/6K1 w - - 0 1";
    expect(why(fen, "Kf2", { cp: 300, pv: "c4f7 e8f7 f3g5 f7e8 g5e4".split(" ") }, { cp: 100, pv: "g1f2 e8e7".split(" ") })).toBe("Bxf7 wins a pawn in a few moves.");
  });

  it("names two pieces won in one line", () => {
    const fen = "r3k3/1p4p1/8/8/8/3Q4/8/6K1 w - - 0 1";
    expect(why(fen, "Kg2", { cp: 900, pv: "d3b5 e8f8 b5b7 g7g6 b7a8".split(" ") }, { cp: 500, pv: "g1g2 e8e7".split(" ") })).toBe("Qb5 wins a rook and a pawn in a few moves.");
  });

  it("doesn't call something safe because the other side has a check to answer first", () => {
    // The knight on e6 still takes the pawn on g5 a move later.
    const fen = "2r3k1/8/4n3/3N2P1/8/8/8/1K6 w - - 0 1";
    expect(why(fen, "Kb2", { cp: 500, pv: "d5e7 g8h7 e7c8 e6f4".split(" ") }, { cp: 100, pv: "b1b2 g8g7".split(" ") })).toBe("Ne7 gives check and attacks their rook on c8, and wins a rook in a few moves.");
  });

  it("calls it a trade when the piece attacked can take first", () => {
    const fen = "3q2k1/8/8/5n2/8/8/2Q5/6K1 b - - 0 1";
    expect(why(fen, "Kg7", { cp: 0, pv: "d8d3 c2c1".split(" ") }, { cp: -100, pv: "g8g7 g1g2".split(" ") })).toContain("offers to trade queens");
  });

  it("gives no number when a score is at the engine's limit", () => {
    const fen = "4k3/8/8/8/8/8/3P4/4K3 w - - 0 1";
    expect(why(fen, "Kd1", { cp: -300, pv: ["e1f1"] }, { cp: -1000, pv: ["e1d1"] })).toBe("The engine rates Kf1 much better, but no simple reason stands out.");
  });

  it("explains castling", () =>
    expect(why("4k3/8/8/8/8/8/5PPP/4K2R w K - 0 1", "h3", { cp: 300, pv: ["e1g1"] }, { cp: 250 })).toContain("O-O gets your king to safety"));
});

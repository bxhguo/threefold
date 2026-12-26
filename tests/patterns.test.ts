import { Chess, type Color } from "chess.js";
import { describe, expect, it } from "vitest";
import { type GameReview, gradeFor, type MoveReview } from "../src/analysis/analyze.ts";
import { type Game, parseGame, uci } from "../src/analysis/game.ts";
import type { Line } from "../src/engine/engine.ts";
import { type GameFacts, gameFacts, type MoveFact } from "../src/patterns/facts.ts";
import { swing } from "../src/analysis/threats.ts";
import { enough, findPatterns } from "../src/patterns/patterns.ts";

const line = (moves: string, mate: number | null = null): Line => ({ cp: 0, mate, pv: moves.split(" ") });

/** A review where every move is the engine's choice, apart from the changes given by half-move. */
function reviewOf(game: Game, changes: Record<number, Partial<MoveReview>> = {}, family: string | null = null): GameReview {
  const moves = game.moves.map((move, ply): MoveReview => {
    const best = line(uci(move));
    const loss = changes[ply]?.loss ?? 0;
    const winBefore = changes[ply]?.winBefore ?? 50;
    return {
      ply, color: move.color, san: move.san, uci: uci(move), winBefore, winAfter: winBefore - loss, loss,
      grade: gradeFor(loss, loss === 0), label: null, best, played: best, ...changes[ply],
    };
  });
  return {
    engine: "test", depth: 14, checkedGreat: false, moves, whiteWin: [], accuracy: { white: null, black: null },
    opening: { plies: 0, name: family, family },
  };
}

const facts = (pgn: string, side: Color, changes?: Record<number, Partial<MoveReview>>) => {
  const game = parseGame(pgn);
  return gameFacts("game", game, reviewOf(game, changes), side);
};
const from = (fen: string, moves: string) => `[SetUp "1"]\n[FEN "${fen}"]\n\n${moves}`;

describe("what a move counts as", () => {
  it("is the opening up to move 12 and the middlegame after that, for both sides", () => {
    // Knights going back and forth, so all 14 pieces stay on the board.
    const moves = Array.from({ length: 14 }, (_, i) => `${i + 1}. ${i % 2 ? "Ng1 Ng8" : "Nf3 Nf6"}`).join(" ");
    for (const side of ["w", "b"] as const) {
      const phases = facts(moves, side).moves.map(({ number, phase }) => `${number} ${phase}`);
      expect(phases.slice(10)).toEqual(["11 opening", "12 opening", "13 middlegame", "14 middlegame"]);
    }
  });

  it("is the endgame once 6 pieces are left, counting both sides but no pawns or kings", () => {
    const seven = "rnb1k3/pppppppp/8/8/8/8/PPPPPPPP/RNBQK3 w - - 0 1";
    const six = "rn2k3/pppppppp/8/8/8/8/PPPPPPPP/RNBQK3 w - - 0 1";
    expect(facts(from(seven, "1. a3 a6"), "w").moves[0]!.phase).toBe("opening");
    expect(facts(from(six, "1. a3 a6"), "w").moves[0]!.phase).toBe("endgame");
  });

  it("uses the time I had before the move, which is written on my move before", () => {
    const clocked = `[TimeControl "100+2"]\n\n1. e4 {[%clk 0:00:51]} 1... e5 {[%clk 0:00:10]} 2. Nf3 {[%clk 0:00:50]} 2... Nc6 {[%clk 0:00:09]} 3. Bb5 {[%clk 0:00:19]} 3... a6 {[%clk 0:00:08]} 4. Ba4 {[%clk 0:00:18]}`;
    expect(facts(clocked, "w").moves.map(({ clock }) => clock)).toEqual(["plenty", "plenty", "some", "short"]);
    expect(facts(clocked, "b").moves.map(({ clock }) => clock)).toEqual(["plenty", "short", "short"]);
  });
  it("has no clock in a daily game", () => {
    expect(facts(`[TimeControl "1/259200"]\n\n1. e4 {[%clk 71:59:00]} 1... e5`, "w").moves[0]!.clock).toBeNull();
  });

  it("only counts towards the averages outside book, when I had a choice, and from 10 to 90", () => {
    const changes = { 0: { label: "book" }, 2: { label: "forced" }, 4: { winBefore: 9.9 }, 6: { winBefore: 10 }, 8: { winBefore: 90 }, 10: { winBefore: 90.1 }, 12: { label: "miss" } } as const;
    const { moves } = facts("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6", "w", changes);
    expect(moves.map(({ counted }) => counted)).toEqual([false, false, false, true, true, false, true]);
  });
});

describe("material in a line", () => {
  const open = "r3k3/8/8/3p4/8/8/8/R3K1N1 w - - 0 1";
  it("counts captures by both sides", () => {
    expect(swing(open, "a1a8 e8d7 a8d8 d7d8".split(" "), 5, "w").gain).toBe(0);
    expect(swing(open, "a1a8 e8d7 a8a1".split(" "), 5, "w").gain).toBe(5);
    expect(swing(open, "a1a8 e8d7 a8a1".split(" "), 5, "b").gain).toBe(-5);
  });
  it("doesn't count a capture that is taken back on the next half-move", () => {
    const fen = "3rk3/8/8/3n4/8/8/8/3QK3 w - - 0 1";
    expect(swing(fen, "d1d5 d8d5".split(" "), 1, "w").gain).toBe(3 - 9);
    expect(swing(fen, "d1d5 e8e7".split(" "), 1, "w").gain).toBe(3);
  });
  it("counts what a promotion gains", () => {
    expect(swing("8/P3k3/8/8/8/8/8/4K3 w - - 0 1", ["a7a8q"], 5, "w").gain).toBe(8);
  });
});

describe("mistake types", () => {
  /** The type of a White move, given the engine's best line and the line after the move played. */
  const typeOf = (fen: string, san: string, best: Line, played: string, loss = 25, mate: number | null = null) =>
    facts(from(fen, `1. ${san}`), "w", { 0: { loss, best, played: line(played, mate) } }).moves[0]!.mistake;

  const mating = "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1";
  it("is a missed mate when the mate is gone", () => {
    expect(typeOf(mating, "h3", line("a1a8", 1), "h2h3 h7h6")).toBe("missed mate");
    expect(typeOf(mating, "h3", line("a1a8", 1), "h2h3 h7h6", 25, 2)).not.toBe("missed mate");
  });
  it("doesn't count a missed mate that chess.com wouldn't call a mistake", () => {
    expect(typeOf(mating, "h3", line("a1a8", 1), "h2h3 h7h6", 0.5)).toBeNull();
  });
  it("is an allowed mate even when a piece hangs too, but not if the mate was coming anyway", () => {
    const fen = "3rk3/8/8/8/8/8/8/Q5K1 w - - 0 1";
    expect(typeOf(fen, "Qd4", line("a1a2 e8e7"), "a1d4 d8d4", 25, -3)).toBe("allowed mate");
    expect(typeOf(fen, "Qd4", line("a1a2 e8e7", -5), "a1d4 d8d4", 25, -3)).toBe("hung a piece");
  });
  it("is a hung piece when the reply can win 2 or more", () => {
    expect(typeOf("3rk3/8/8/8/8/8/8/Q5K1 w - - 0 1", "Qd4", line("a1a2 e8e7"), "a1d4 d8d4")).toBe("hung a piece");
  });
  it("is missed material when only the best line wins 2 or more", () => {
    const fen = "4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1";
    expect(typeOf(fen, "Ke2", line("d1d5 e8e7"), "e1e2 d5f4 e2e3")).toBe("missed material");
    expect(typeOf(fen, "Ke2", line("d1d5 e8e7"), "e1e2 e8e7 d1d5")).toBe("strategy");
  });
  it("is an allowed tactic when the line after my move wins them 2 or more", () => {
    // The knight forks the king and the rook, so nothing hangs yet right after my move.
    const fen = "4k3/8/8/8/1n6/8/8/R3K3 w - - 0 1";
    expect(typeOf(fen, "Kf1", line("e1d2 e8e7"), "e1f1 b4c2 f1e2 c2a1 e2d3")).toBe("allowed a tactic");
  });
  it("isn't an allowed tactic when I start an even trade", () => {
    expect(typeOf("3rk3/8/8/8/8/8/8/3RK3 w - - 0 1", "Rxd8+", line("d1a1 e8e7"), "d1d8 e8d8 e1e2")).toBe("strategy");
  });
  it("compares what the two lines win, so taking the smaller piece still misses material", () => {
    const fork = "4k3/8/8/2q1n3/3P4/8/8/4K3 w - - 0 1";
    expect(typeOf(fork, "dxe5", line("d4c5 e8e7"), "d4e5 c5e5 e1f1")).toBe("missed material");
  });
  it("puts a lone pawn with the tactics, but only when nothing bigger fits", () => {
    const pawn = "4k3/8/8/3p4/8/8/3R4/4K3 w - - 0 1";
    expect(typeOf(pawn, "Ke2", line("d2d5 e8e7"), "e1e2 e8e7 e2e3")).toBe("missed a pawn");
    expect(typeOf("3rk3/8/8/8/8/8/3P4/4K3 w - - 0 1", "Kf2", line("e1e2 e8e7"), "e1f2 d8d2 f2e3")).toBe("lost a pawn");
    // The best line wins a pawn, but the move played loses a rook to a fork.
    const fork = "4k3/8/8/7p/1n6/8/8/R3K2R w - - 0 1";
    expect(typeOf(fork, "Kf1", line("h1h5 e8e7"), "e1f1 b4c2 f1e2 c2a1 h1a1")).toBe("allowed a tactic");
  });
  it("only looks at Mistakes and Blunders", () => {
    expect(typeOf("3rk3/8/8/8/8/8/8/Q5K1 w - - 0 1", "Qd4", line("a1a2 e8e7"), "a1d4 d8d4", 9.9)).toBeNull();
  });
});

describe("the opening's name", () => {
  const family = (headers: string) => {
    const game = parseGame(`${headers}\n\n1. e4 e5`);
    return gameFacts("game", game, reviewOf(game, {}, "King's Pawn Game"), "w").family;
  };
  it("is chess.com's, or the openings set's for other games", () => {
    expect(family('[ECOUrl "https://www.chess.com/openings/Kings-Pawn-Opening-1...e5"]')).toBe("King's Pawn Opening");
    expect(family("")).toBe("King's Pawn Game");
  });
});

describe("a whole game", () => {
  const moves = Array.from({ length: 14 }, (_, i) => `${i + 1}. ${i % 2 ? "Ng1 Ng8" : "Nf3 Nf6"}`).join(" ");
  const won = (win: number) => ({ winBefore: win });

  it("is winning from the second of my moves in a row at 85 or more", () => {
    expect(facts(moves, "w", { 4: won(85), 6: won(84.9), 8: won(85), 10: won(85) }).winningFrom).toBe(10);
    // The opponent being ahead in between isn't one of my moves.
    expect(facts(moves, "w", { 4: won(85), 5: won(90), 6: won(85) }).winningFrom).toBe(6);
    expect(facts(moves, "w", { 4: won(85), 8: won(85) }).winningFrom).toBeNull();
  });
  it("takes my win chance before my 12th move", () => {
    expect(facts(moves, "w", { 22: won(61) }).winAtMove12).toBe(61);
    expect(facts(moves, "b", { 23: won(62) }).winAtMove12).toBe(62);
    expect(facts("1. e4 e5", "w").winAtMove12).toBeNull();
  });
});

describe("patterns", () => {
  let made = 0;
  /** A game with made-up moves, given as [phase, loss]. */
  const gameWith = (moves: [MoveFact["phase"], number][], change: Partial<GameFacts> = {}): GameFacts => {
    const id = `game ${made++}`;
    return {
      id, side: "w", outcome: "Won", family: null, winAtMove12: null, winningFrom: null,
      moves: moves.map(([phase, loss], i): MoveFact => ({
        gameId: id, ply: i * 2, number: i + 1, side: "w", before: new Chess().fen(), san: "e4", uci: "e2e4", grade: gradeFor(loss, false),
        best: line("e2e4"), played: line("e2e4"), loss, winBefore: 50, counted: true, phase, clock: null, mistake: null,
      })),
      ...change,
    };
  };
  const times = <T,>(count: number, make: (i: number) => T) => Array.from({ length: count }, (_, i) => make(i));

  it("costs a group by how much more it loses than usual, for each game analysed", () => {
    const { overall, phases, leaks, strengths } = findPatterns(times(10, () => gameWith([["opening", 2], ["opening", 4], ["middlegame", 12]])));
    expect(overall.average).toBeCloseTo(6);
    expect(phases.map(({ group }) => [group.average, group.cost].map((n) => +n.toFixed(6)))).toEqual([[3, -6], [12, 6], [0, 0]]);
    expect(leaks).toMatchObject([{ kind: "phase", phase: "middlegame" }]);
    expect(strengths).toMatchObject([{ kind: "phase", phase: "opening" }]);
  });

  it("leaves groups from fewer than 10 games out of the ranking", () => {
    const games = [...times(9, () => gameWith([["opening", 2], ["endgame", 30]])), ...times(3, () => gameWith([["opening", 2]]))];
    const { phases, leaks, strengths } = findPatterns(games);
    expect(phases.map(({ group }) => enough(group))).toEqual([true, false, false]);
    expect(leaks).toEqual([]);
    expect(strengths).toMatchObject([{ phase: "opening" }]);
  });

  it("says when a difference could be chance", () => {
    const middlegame = (losses: number[]) => findPatterns(losses.map((loss) => gameWith([["opening", 5], ["middlegame", loss]]))).phases[1]!.group;
    expect(middlegame(times(20, (i) => 14 + (i % 3))).clear).toBe(true);
    // The same average, but all from one terrible game.
    expect(middlegame(times(20, (i) => (i ? 2 : 262))).clear).toBe(false);
  });
  it("never calls a group with every move in it a pattern", () => {
    const { phases, leaks } = findPatterns(times(12, (i) => gameWith([["opening", i], ["opening", 3 * i]])));
    expect(phases[0]!.group).toMatchObject({ cost: 0, clear: false });
    expect(leaks).toEqual([]);
  });

  it("keeps the same opening apart by colour, with results and the win chance at move 12", () => {
    const scotch = { family: "Scotch Game" };
    const { openings } = findPatterns([
      gameWith([["opening", 1]], { ...scotch, outcome: "Won", winAtMove12: 60 }),
      gameWith([["opening", 5]], { ...scotch, outcome: "Lost", winAtMove12: 40 }),
      gameWith([["opening", 3]], { ...scotch, outcome: "Draw" }),
      gameWith([["opening", 9]], { ...scotch, side: "b", outcome: "Lost", winAtMove12: 20 }),
    ]);
    expect(openings).toMatchObject([
      { family: "Scotch Game", side: "w", games: 3, average: 3, results: { won: 1, drawn: 1, lost: 1 }, winAtMove12: 50, gamesAtMove12: 2 },
      { family: "Scotch Game", side: "b", games: 1, results: { won: 0, drawn: 0, lost: 1 }, winAtMove12: 20 },
    ]);
  });

  it("groups mistakes into tactics allowed, tactics missed and strategy, counting each game once", () => {
    const made = (mistakes: MoveFact["mistake"][]) => {
      const game = gameWith(mistakes.map(() => ["opening", 15]));
      return { ...game, moves: game.moves.map((move, i) => ({ ...move, mistake: mistakes[i]! })) };
    };
    const { mistakes } = findPatterns([made(["hung a piece", "lost a pawn", null]), made(["hung a piece", "missed mate", "strategy"])]);
    expect(mistakes.map(({ group, moves, games }) => [group, moves.length, games])).toEqual([["allowed", 3, 2], ["missed", 1, 1], ["strategy", 1, 1]]);
    expect(mistakes[0]!.types.find(({ type }) => type === "hung a piece")).toMatchObject({ games: 2 });
  });

  it("finds the move that lost the most after I was winning, in games I didn't win", () => {
    const moves: [MoveFact["phase"], number][] = [["opening", 40], ["middlegame", 1], ["middlegame", 30], ["endgame", 8]];
    const { winning } = findPatterns([
      gameWith(moves, { winningFrom: 2, outcome: "Draw" }),
      gameWith(moves, { winningFrom: 2, outcome: "Won" }),
      gameWith(moves, { winningFrom: 2, outcome: null }),
      gameWith(moves, { outcome: "Lost" }),
    ]);
    expect(winning.games).toBe(2);
    expect(winning.slips).toMatchObject([{ ply: 4, loss: 30 }]);
  });
});

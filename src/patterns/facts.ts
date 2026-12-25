import { Chess, type Color } from "chess.js";
import type { GameReview, Grade, MoveReview } from "../analysis/analyze.ts";
import { captureCheck, pieceValue, promotionGain } from "../analysis/captureCheck.ts";
import { PATTERNS as P } from "../analysis/constants.ts";
import type { Game } from "../analysis/game.ts";
import { type Outcome, outcomeFor, startingClock } from "../analysis/pgnFile.ts";
import type { Line } from "../engine/engine.ts";

export const PHASES = ["opening", "middlegame", "endgame"] as const;
export type Phase = (typeof PHASES)[number];
export const CLOCKS = ["plenty", "some", "short"] as const;
export type Clock = (typeof CLOCKS)[number];
/** In the order they are tried. A mistake gets the first one that fits. */
export const MISTAKES = ["missed mate", "hung a piece", "missed material", "allowed a tactic", "other"] as const;
export type Mistake = (typeof MISTAKES)[number];

/** One of my moves, with everything the patterns ask about it. */
export interface MoveFact {
  gameId: string;
  /** Half-moves played before it. */
  ply: number;
  /** Its number in the game, counting a move by each side as one. */
  number: number;
  side: Color;
  /** The position before it. */
  before: string;
  san: string;
  uci: string;
  grade: Grade;
  best: Line;
  /** The line after it, starting with it. */
  played: Line;
  loss: number;
  winBefore: number;
  /** Whether the averages include it. */
  counted: boolean;
  phase: Phase;
  /** Null when the clock isn't known. */
  clock: Clock | null;
  /** Set for every Mistake and Blunder, and for a missed mate whatever its grade. */
  mistake: Mistake | null;
}

export interface GameFacts {
  id: string;
  side: Color;
  outcome: Outcome | null;
  /** The part of the opening's name before the colon. */
  family: string | null;
  moves: MoveFact[];
  /** My win chance before my 12th move, or null when the game was over by then. */
  winAtMove12: number | null;
  /** The half-move where I had been winning for two moves in a row, or null if that never happened. */
  winningFrom: number | null;
}

const piecesLeft = (fen: string) => fen.split(" ")[0]!.replace(/[^nbrq]/gi, "").length;

export const moveNumberOf = (ply: number, first: Color) => Math.floor((first === "w" ? ply : ply + 1) / 2) + 1;

function phaseOf(fen: string, moveNumber: number): Phase {
  if (piecesLeft(fen) <= P.endgamePieces) return "endgame";
  return moveNumber <= P.openingMoves ? "opening" : "middlegame";
}

const clockOf = (share: number): Clock => (share > P.plentyOfTime ? "plenty" : share >= P.shortOfTime ? "some" : "short");

/**
 * The material `side` is up after `count` half-moves of a line, compared with the start. The half-move after
 * that is looked at too, so taking something that is taken straight back isn't a gain.
 */
export function lineGain(fen: string, line: string[], count: number, side: Color): number {
  const chess = new Chess(fen);
  let balance = 0;
  let atEnd = 0;
  for (const [i, text] of line.slice(0, count + 1).entries()) {
    const move = chess.move({ from: text.slice(0, 2), to: text.slice(2, 4), promotion: text[4] });
    balance += (move.color === side ? 1 : -1) * (pieceValue(move.captured) + promotionGain(move));
    atEnd = i < count ? balance : Math.min(atEnd, balance);
  }
  return atEnd;
}

function mistakeType(game: Game, review: MoveReview): Mistake | null {
  const move = game.moves[review.ply]!;
  const { best, played } = review;
  if ((best.mate ?? 0) > 0 && !((played.mate ?? 0) > 0)) return "missed mate";
  if (review.grade !== "mistake" && review.grade !== "blunder") return null;
  if (captureCheck(new Chess(move.after), move) >= P.minMaterial) return "hung a piece";
  const wins = (line: string[]) => lineGain(move.before, line, P.lineLength, move.color) >= P.minMaterial;
  if (wins(best.pv) && !wins(played.pv)) return "missed material";
  // Counted from before my move, so an even trade that I started isn't a loss.
  const opponent = move.color === "w" ? "b" : "w";
  if (lineGain(move.before, played.pv, P.lineLength + 1, opponent) >= P.minMaterial) return "allowed a tactic";
  return "other";
}

/** Everything the patterns need from one reviewed game. */
export function gameFacts(id: string, game: Game, review: GameReview, side: Color): GameFacts {
  const { headers, moves: played, clocks, first } = game;
  const startTime = startingClock(headers.TimeControl);
  const moves: MoveFact[] = [];
  let winAtMove12: number | null = null;
  let winningFrom: number | null = null;
  let previous: MoveReview | null = null;

  for (const judged of review.moves) {
    if (judged.color !== side) continue;
    const { ply, winBefore, loss, label, san, uci, grade, best } = judged;
    const { before } = played[ply]!;
    const number = moveNumberOf(ply, first);
    // A clock is written after each move, so the time I had is on my move before.
    const time = previous ? clocks[previous.ply] : startTime;
    moves.push({
      gameId: id,
      ply,
      number,
      side,
      before,
      san,
      uci,
      grade,
      best,
      played: judged.played,
      loss,
      winBefore,
      counted: label !== "book" && label !== "forced" && winBefore >= P.minWin && winBefore <= P.maxWin,
      phase: phaseOf(before, number),
      clock: startTime && time !== null && time !== undefined ? clockOf(time / startTime) : null,
      mistake: mistakeType(game, judged),
    });
    if (number === P.openingMoves) winAtMove12 = winBefore;
    if (winningFrom === null && previous && previous.winBefore >= P.winning && winBefore >= P.winning) winningFrom = ply;
    previous = judged;
  }
  return { id, side, outcome: outcomeFor(side, headers), family: review.opening.family, moves, winAtMove12, winningFrom };
}

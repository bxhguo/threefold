import { Chess, type Color } from "chess.js";
import { type GameReview, type Grade, isError, type MoveReview } from "../analysis/analyze.ts";
import { captureCheck, pieceValue, promotionGain } from "../analysis/captureCheck.ts";
import { PATTERNS as P } from "../analysis/constants.ts";
import type { Game } from "../analysis/game.ts";
import { describeOpening, type Outcome, outcomeFor, startingClock } from "../analysis/pgnFile.ts";
import type { Line } from "../engine/engine.ts";

export const PHASES = ["opening", "middlegame", "endgame"] as const;
export type Phase = (typeof PHASES)[number];
export const CLOCKS = ["plenty", "some", "short"] as const;
export type Clock = (typeof CLOCKS)[number];
/**
 * Chess.com's Advanced Stats splits play into tactics, both my own that I miss and my opponent's that I allow,
 * and strategy. It doesn't say how it tells them apart, so the rules for each type are ours.
 */
export const MISTAKES = {
  allowed: ["allowed mate", "hung a piece", "allowed a tactic", "lost a pawn"],
  missed: ["missed mate", "missed material", "missed a pawn"],
  strategy: ["strategy"],
} as const;
export type MistakeGroup = keyof typeof MISTAKES;
export type Mistake = (typeof MISTAKES)[MistakeGroup][number];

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
  /** Set for every Mistake and Blunder. */
  mistake: Mistake | null;
}

export interface GameFacts {
  id: string;
  side: Color;
  outcome: Outcome | null;
  /** The opening family as chess.com names it, or from the openings set for games without that. */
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

const matesFor = ({ mate }: Line) => mate !== null && mate > 0;
const matesAgainst = ({ mate }: Line) => mate !== null && mate < 0;

/** The first type that fits a Mistake or Blunder. Mates come first, then whole pieces, then pawns. */
function mistakeType(game: Game, review: MoveReview): Mistake | null {
  if (!isError(review)) return null;
  const { ply, best, played } = review;
  const move = game.moves[ply]!;
  if (matesFor(best) && !matesFor(played)) return "missed mate";
  if (matesAgainst(played) && !matesAgainst(best)) return "allowed mate";
  if (captureCheck(new Chess(move.after), move) >= P.minMaterial) return "hung a piece";
  const [could, did] = [best, played].map(({ pv }) => lineGain(move.before, pv, P.lineLength, move.color)) as [number, number];
  // Counted from before my move, so an even trade that I started isn't a loss.
  const theirs = lineGain(move.before, played.pv, P.lineLength + 1, move.color === "w" ? "b" : "w");
  // Winning a knight still misses something when a queen was there to take.
  const missed = could > 0 ? could - did : 0;
  if (missed >= P.minMaterial && could >= P.minMaterial) return "missed material";
  if (theirs >= P.minMaterial) return "allowed a tactic";
  if (missed >= P.pawn) return "missed a pawn";
  if (theirs >= P.pawn) return "lost a pawn";
  return "strategy";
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
  return { id, side, outcome: outcomeFor(side, headers), family: describeOpening(headers) ?? review.opening.family, moves, winAtMove12, winningFrom };
}

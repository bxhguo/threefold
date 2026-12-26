import { Chess, type Move } from "chess.js";
import type { MoveReview } from "./analyze.ts";
import { captureCheck } from "./captureCheck.ts";
import { BOOK_MAX_LOSS, BRILLIANT, GREAT, MISS } from "./constants.ts";

export type Label = "forced" | "book" | "brilliant" | "great" | "miss";

/** What the label rules need to know about one move. Win chances belong to the mover. */
export interface MoveFacts {
  move: Move;
  previous: Move | undefined;
  previousLoss: number;
  legalMoves: number;
  inBook: boolean;
  loss: number;
  winBefore: number;
  winAfter: number;
}

export const isForced = (f: MoveFacts) => f.legalMoves === 1;

export const isBook = (f: MoveFacts) => f.inBook && f.loss < BOOK_MAX_LOSS;

export function isBrilliant(f: MoveFacts): boolean {
  if (f.loss >= BRILLIANT.maxLoss || f.winBefore >= BRILLIANT.maxWinBefore || f.winAfter < BRILLIANT.minWinAfter) return false;
  const sacrifice = (move: Move) => captureCheck(new Chess(move.after), move);
  if (sacrifice(f.move) < BRILLIANT.minSacrifice) return false;
  return new Chess(f.move.before)
    .moves({ verbose: true })
    .some((other) => other.lan !== f.move.lan && sacrifice(other) <= BRILLIANT.alternativeMaxSacrifice);
}

/** Taking back is too easy to find to be Great. */
export const isRecapture = (move: Move, previous: Move | undefined) =>
  move.captured !== undefined && previous?.captured !== undefined && previous.to === move.to;

/** Great, the first way: the opponent slipped, and the best reply changed who's doing well. The win chances are the mover's. */
export function turnedGame(moves: readonly MoveReview[], ply: number): { from: number; to: number } | null {
  const [slip, reply] = [moves[ply - 1], moves[ply]];
  if (!slip || !reply || reply.grade !== "best") return null;
  const [from, to] = [100 - slip.winBefore, reply.winAfter];
  return from < GREAT.winningFrom && to >= GREAT.evenFrom && to - from >= GREAT.minGain ? { from, to } : null;
}

/** Great, the second way: the only good move. This is every rule except the second-best move, which needs its own search. */
export const couldBeOnlyGoodMove = (f: MoveFacts) =>
  f.loss < GREAT.maxLoss && f.winBefore < GREAT.maxWinBefore && f.winAfter >= GREAT.evenFrom;

/** @param best and second: win chances from the two-line search */
export const isOnlyGoodMove = (best: number, second: number) => best - second >= GREAT.minGap;

export const isMiss = (f: MoveFacts) =>
  f.previousLoss >= MISS.opponentMinLoss &&
  f.winBefore >= MISS.minWinBefore &&
  f.loss >= MISS.minLoss &&
  f.winAfter <= MISS.maxWinAfter;

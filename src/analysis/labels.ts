import { Chess, type Move, type Square } from "chess.js";
import { captureCheck, exchangeGain } from "./captureCheck.ts";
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
  const sacrifice = (move: Move) => captureCheck(new Chess(move.after), move.captured);
  if (sacrifice(f.move) < BRILLIANT.minSacrifice) return false;
  return new Chess(f.move.before)
    .moves({ verbose: true })
    .some((other) => other.lan !== f.move.lan && sacrifice(other) <= BRILLIANT.alternativeMaxSacrifice);
}

/** The opponent could have won this piece if the mover had passed. */
function wasUnderAttack(before: string, square: Square): boolean {
  const [board, turn, castling, , ...counters] = before.split(" ");
  const passed = new Chess([board, turn === "w" ? "b" : "w", castling, "-", ...counters].join(" "));
  return exchangeGain(passed, square) > 0;
}

/** Every Great rule except the second-best move, which needs its own search. */
export function couldBeGreat(f: MoveFacts): boolean {
  if (f.loss >= GREAT.maxLoss || f.winBefore >= GREAT.maxWinBefore) return false;
  if (new Chess(f.move.before).inCheck()) return false;
  if (f.move.captured && f.previous?.captured && f.previous.to === f.move.to) return false;
  return f.move.captured !== undefined || !wasUnderAttack(f.move.before, f.move.from);
}

const band = (win: number) => (win >= GREAT.winningFrom ? 2 : win >= GREAT.evenFrom ? 1 : 0);

/** @param best and second: win chances from the two-line search */
export const isOnlyGoodMove = (best: number, second: number) => best - second >= GREAT.minGap && band(second) < band(best);

export const isMiss = (f: MoveFacts) =>
  f.previousLoss >= MISS.opponentMinLoss &&
  f.winBefore >= MISS.minWinBefore &&
  f.loss >= MISS.minLoss &&
  f.winAfter <= MISS.maxWinAfter;

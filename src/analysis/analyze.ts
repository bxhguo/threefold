import { Chess, type Color } from "chess.js";
import type { Engine, Line, Position } from "../engine/engine.ts";
import { gameAccuracy } from "./accuracy.ts";
import { findOpening, type Opening } from "./book.ts";
import { CP_LIMIT, DEPTH, ENGINE, GRADE_LIMITS, LABEL_RULES } from "./constants.ts";
import { type Game, uci } from "./game.ts";
import { couldBeOnlyGoodMove, isBook, isBrilliant, isForced, isMiss, isOnlyGoodMove, isRecapture, type Label, type MoveFacts, turnedGame } from "./labels.ts";
import { winChance } from "./winChance.ts";

export type Grade = "best" | "excellent" | "good" | "inaccuracy" | "mistake" | "blunder";

export interface MoveReview {
  ply: number;
  color: Color;
  san: string;
  uci: string;
  /** Win chances belong to the mover: before the move, and after what it lost. */
  winBefore: number;
  winAfter: number;
  loss: number;
  grade: Grade;
  /** Shown instead of the grade when there is one, but it never replaces it. */
  label: Label | null;
  best: Line;
  /** The line after the played move, starting with it. Same as `best` when that was played. */
  played: Line;
}

export interface GameReview {
  engine: string;
  depth: number;
  /** False when the second-best searches were skipped, so no move can be Great. */
  checkedGreat: boolean;
  /** Which `LABEL_RULES` the labels follow. Reviews saved before there was a number don't have one. */
  labelRules?: number;
  moves: MoveReview[];
  /** White's win chance in every position, from the start to the final one. */
  whiteWin: number[];
  accuracy: { white: number | null; black: number | null };
  opening: Opening;
}

export const isError = (move: Pick<MoveReview, "grade">) => move.grade === "mistake" || move.grade === "blunder";

/** The moves a graph flags, whoever played them: Brilliant, Great, Miss, Mistake and Blunder. */
export const isTurningPoint = (move: Pick<MoveReview, "grade" | "label">) => isError(move) || move.label === "brilliant" || move.label === "great";

/** Where a move was played, with the moves that led there. */
export const positionBefore = (game: Game, ply: number): Position => ({ startFen: game.startFen, moves: game.moves.slice(0, ply).map(uci) });

export interface AnalyzeOptions {
  depth: number;
  /** Search for second-best moves, which Great needs. Only for games that get opened. */
  checkGreat?: boolean;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  /** Asked before each move. The review waits for as long as the promise does. */
  pause?: () => Promise<void> | undefined;
}

export function gradeFor(loss: number, isBest: boolean): Grade {
  if (isBest) return "best";
  return GRADE_LIMITS.find(([, limit]) => loss < limit)?.[0] ?? "blunder";
}

export async function analyzeGame(game: Game, engine: Engine, options: AnalyzeOptions): Promise<GameReview> {
  const { depth, checkGreat = false, signal, onProgress, pause } = options;
  const played = game.moves.map(uci);
  const opening = game.startFen
    ? { plies: 0, name: null, family: null }
    : findOpening(game.moves.map((m) => m.after));

  await engine.newGame();
  const moves: MoveReview[] = [];
  const whiteWin: number[] = [];

  for (const [ply, move] of game.moves.entries()) {
    await pause?.();
    const [best] = await engine.search(positionBefore(game, ply), { depth, signal }) as [Line];
    const winBefore = winChance(best.cp);
    let line = best;
    let loss = 0;
    const isMate = new Chess(move.after).isCheckmate();
    const isBest = isMate || best.pv[0] === played[ply];
    if (isMate) {
      line = { cp: CP_LIMIT, mate: 1, pv: [played[ply]!] };
    } else if (!isBest) {
      [line] = await engine.search(positionBefore(game, ply), { depth, searchMoves: [played[ply]!], signal }) as [Line];
      loss = Math.max(0, winBefore - winChance(line.cp));
    }
    whiteWin.push(move.color === "w" ? winBefore : 100 - winBefore);
    moves.push({
      ply,
      color: move.color,
      san: move.san,
      uci: played[ply]!,
      winBefore,
      winAfter: winBefore - loss,
      loss,
      grade: gradeFor(loss, isBest),
      label: null,
      best,
      played: line,
    });
    onProgress?.(ply + 1, game.moves.length);
  }
  whiteWin.push(await finalWhiteWin(game, engine, depth, signal));

  // Labels come after every main search, so the extra searches can't change a grade.
  await addLabels(game, engine, moves, opening, checkGreat, signal);

  return {
    engine: ENGINE.version,
    depth,
    checkedGreat: checkGreat,
    labelRules: LABEL_RULES,
    moves,
    whiteWin,
    accuracy: gameAccuracy(moves.map((m) => m.loss), game.first),
    opening,
  };
}

/** Redoes the labels of a saved review under today's rules. Only the second-best searches need the engine, so it takes seconds. */
export async function relabel(game: Game, review: GameReview, engine: Engine, signal?: AbortSignal): Promise<GameReview> {
  await engine.newGame();
  const moves = review.moves.map((move) => ({ ...move, label: null }));
  await addLabels(game, engine, moves, review.opening, true, signal);
  return { ...review, checkedGreat: true, labelRules: LABEL_RULES, moves };
}

async function addLabels(game: Game, engine: Engine, moves: MoveReview[], opening: Opening, checkGreat: boolean, signal?: AbortSignal) {
  for (const [ply, review] of moves.entries()) {
    const move = game.moves[ply]!;
    const facts: MoveFacts = {
      move,
      previous: game.moves[ply - 1],
      previousLoss: moves[ply - 1]?.loss ?? 0,
      legalMoves: new Chess(move.before).moves().length,
      inBook: ply < opening.plies,
      loss: review.loss,
      winBefore: review.winBefore,
      winAfter: review.winAfter,
    };
    if (isForced(facts)) review.label = "forced";
    else if (isBook(facts)) review.label = "book";
    else if (isBrilliant(facts)) review.label = "brilliant";
    else if (checkGreat && (await isGreat(ply, facts))) review.label = "great";
    else if (isMiss(facts)) review.label = "miss";
  }

  async function isGreat(ply: number, facts: MoveFacts): Promise<boolean> {
    if (isRecapture(facts.move, facts.previous)) return false;
    if (turnedGame(moves, ply)) return true;
    if (!couldBeOnlyGoodMove(facts)) return false;
    const [first, second] = await engine.search(positionBefore(game, ply), { depth: DEPTH.secondBest, multiPv: 2, signal });
    if (!first || !second || first.pv[0] !== moves[ply]!.uci) return false;
    return isOnlyGoodMove(winChance(first.cp), winChance(second.cp));
  }
}

async function finalWhiteWin(game: Game, engine: Engine, depth: number, signal?: AbortSignal): Promise<number> {
  // Replayed from the start, because a repetition can't be seen from the last position alone.
  const chess = new Chess(game.startFen);
  for (const move of game.moves) chess.move({ from: move.from, to: move.to, promotion: move.promotion });
  const side = chess.turn() === "w" ? 1 : -1;
  if (chess.isCheckmate()) return winChance(-CP_LIMIT * side);
  if (chess.isGameOver()) return winChance(0);
  const [line] = await engine.search({ startFen: game.startFen, moves: game.moves.map(uci) }, { depth, signal }) as [Line];
  return winChance(line.cp * side);
}

import type { Color } from "chess.js";
import { type GameReview, isError, positionBefore } from "../analysis/analyze.ts";
import { DEPTH, ENGINE, PRACTICE, SAVED_LINE } from "../analysis/constants.ts";
import type { Game } from "../analysis/game.ts";
import { winChance } from "../analysis/winChance.ts";
import type { Engine, Line } from "../engine/engine.ts";

/** One of my mistakes where a single move was clearly best. */
export interface FoundPuzzle {
  /** Half-moves played before it. */
  ply: number;
  best: Line;
}

/** What came of looking for puzzles in one game. */
export interface PuzzleCheck {
  engine: string;
  /** Whose mistakes were looked at. */
  side: Color;
  found: FoundPuzzle[];
  /** Why it couldn't be done. */
  problem?: string;
}

interface Work {
  signal?: AbortSignal;
  /** Asked before each search, which waits for as long as the promise does. */
  pause?: () => Promise<void> | undefined;
}

/** Looks at every Mistake and Blunder one side made, and keeps those where one move stands out. */
export async function findPuzzles(game: Game, review: GameReview, side: Color, engine: Engine, { signal, pause }: Work = {}): Promise<PuzzleCheck> {
  const mistakes = review.moves.filter((move) => move.color === side && isError(move));
  const found: FoundPuzzle[] = [];
  if (mistakes.length) await engine.newGame();
  for (const { ply, uci } of mistakes) {
    await pause?.();
    const [best, second] = await engine.search(positionBefore(game, ply), { depth: DEPTH.practice, multiPv: 2, signal });
    // This search sometimes likes the move I played after all, and then there is nothing to find.
    if (!best || !second || best.pv[0] === uci) continue;
    if (winChance(best.cp) - winChance(second.cp) >= PRACTICE.minGap) found.push({ ply, best: { ...best, pv: best.pv.slice(0, SAVED_LINE) } });
  }
  return { engine: ENGINE.version, side, found };
}

/** Plays an answer out at the same depth. Gives the line after it and the win chance it loses against the best move. */
export async function judge(game: Game, { ply, best }: FoundPuzzle, answer: string, engine: Engine): Promise<{ loss: number; line: Line }> {
  const [line] = (await engine.search(positionBefore(game, ply), { depth: DEPTH.practice, searchMoves: [answer] })) as [Line];
  return { loss: Math.max(0, winChance(best.cp) - winChance(line.cp)), line };
}

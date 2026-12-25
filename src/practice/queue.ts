import type { Color } from "chess.js";
import { type Clock, type GameFacts, MISTAKES, type Mistake, type MistakeGroup, type MoveFact, type Phase } from "../patterns/facts.ts";
import { slipOf } from "../patterns/patterns.ts";
import type { FoundPuzzle } from "./puzzles.ts";
import { isDue, isRetired, type Progress, startOfDay } from "./schedule.ts";

/** One of the groups on the patterns page. */
export type Pattern =
  | { by: "phase"; phase: Phase }
  | { by: "clock"; clock: Clock }
  | { by: "opening"; side: Color; family: string }
  | { by: "group"; group: MistakeGroup }
  | { by: "mistake"; mistake: Mistake }
  /** Winning games that got away. */
  | { by: "slip" };

export interface Puzzle extends FoundPuzzle {
  key: string;
  fact: MoveFact;
  family: string | null;
  progress: Progress | undefined;
  /** The move that lost the most in a game I was winning and didn't win. */
  slip: boolean;
  /** Its place among the puzzles from its game, the costliest mistake first. */
  place: number;
  endedAt: number;
}

interface Source {
  facts: GameFacts;
  found: FoundPuzzle[];
  practice?: Record<number, Progress>;
  endedAt: number;
}

export function listPuzzles(games: Source[]): Puzzle[] {
  return games.flatMap(({ facts, found, practice, endedAt }) => {
    const byPly = new Map(facts.moves.map((fact) => [fact.ply, fact]));
    const slip = slipOf(facts);
    return found
      .flatMap((puzzle) => {
        const fact = byPly.get(puzzle.ply);
        return fact ? [{ ...puzzle, fact }] : [];
      })
      .sort((a, b) => b.fact.loss - a.fact.loss)
      .map((puzzle, place): Puzzle => ({
        ...puzzle, place, endedAt, family: facts.family, key: `${facts.id} ${puzzle.ply}`, progress: practice?.[puzzle.ply], slip: puzzle.fact === slip,
      }));
  });
}

/** Phases, clocks and openings hold the same moves as on the patterns page, which leaves out positions already won or lost. */
export function matches({ fact, family, slip }: Puzzle, pattern: Pattern | null): boolean {
  switch (pattern?.by) {
    case undefined: return true;
    case "phase": return fact.counted && fact.phase === pattern.phase;
    case "clock": return fact.counted && fact.clock === pattern.clock;
    case "opening": return fact.counted && fact.side === pattern.side && family === pattern.family;
    case "group": return MISTAKES[pattern.group].some((mistake) => mistake === fact.mistake);
    case "mistake": return fact.mistake === pattern.mistake;
    case "slip": return slip;
  }
}

/**
 * The puzzles to do now, in order: the ones coming back, then new ones, then the ones got wrong today.
 * New ones start with the worst mistake of each game, latest game first, so two in a row are rarely from the same game.
 */
export function queueOf(puzzles: Puzzle[], now: number): Puzzle[] {
  const today = startOfDay(now);
  const turn = ({ progress }: Puzzle) => (!progress ? 1 : progress.solved || progress.last < today ? 0 : 2);
  return puzzles
    .filter(({ progress }) => isDue(progress, now))
    .sort((a, b) =>
      turn(a) - turn(b)
      || (a.progress && b.progress ? a.progress.due! - b.progress.due! : a.place - b.place || b.endedAt - a.endedAt));
}

export interface Standing {
  /** To do now. */
  due: number;
  /** Solved, and coming back later. */
  later: number;
  retired: number;
  /** When the next one comes back, and how many come back that day. */
  next: { at: number; count: number } | null;
}

export function standingOf(puzzles: Puzzle[], now: number): Standing {
  const later = puzzles.flatMap(({ progress }) => (progress?.due && progress.due > now ? [progress.due] : []));
  const at = Math.min(...later);
  return {
    due: puzzles.filter(({ progress }) => isDue(progress, now)).length,
    later: later.length,
    retired: puzzles.filter(({ progress }) => isRetired(progress)).length,
    next: later.length ? { at, count: later.filter((due) => due === at).length } : null,
  };
}

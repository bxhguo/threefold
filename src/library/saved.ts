import type { Color } from "chess.js";
import type { GameReview } from "../analysis/analyze.ts";
import { ENGINE, SAVED_LINE } from "../analysis/constants.ts";
import type { Kind } from "../analysis/pgnFile.ts";
import type { Line } from "../engine/engine.ts";
import type { PuzzleCheck } from "../practice/puzzles.ts";
import type { Progress } from "../practice/schedule.ts";

/** What the list needs to know about a finished review, without loading the review itself. */
export interface ResultNote {
  engine: string;
  accuracy: GameReview["accuracy"];
}

export interface SavedGame {
  /** Its `gameKey`. */
  id: string;
  pgn: string;
  kind: Kind;
  /** Seconds since 1970. */
  endedAt: number;
  plies: number;
  /** Only when I picked a side by hand. Otherwise my usernames decide. */
  side?: Color;
  /** Finished reviews by depth, always written together with the review. */
  results: Record<number, ResultNote>;
  /** Why the engine couldn't review it. */
  problem?: string;
  /** My mistakes that make puzzles, once they've been looked for. */
  puzzles?: PuzzleCheck;
  /** How practice is going, by the half-move each puzzle is at. */
  practice?: Record<number, Progress>;
}

/** A finished import has no months left. */
export interface ImportJob {
  username: string;
  /** Still to fetch, such as "2026/12", newest first. */
  months: string[];
  total: number;
  added: number;
  known: number;
  variants: number;
  short: number;
  /** Imports asked for while this one was running, which it carries on with. The numbers above cover them too. */
  later?: { username: string; months: string[] }[];
}

export interface Settings {
  job: ImportJob | null;
  paused: boolean;
}

/** Where games are kept: IndexedDB, or memory when the browser won't save anything. */
export interface Store {
  games(): Promise<SavedGame[]>;
  game(id: string): Promise<SavedGame | undefined>;
  /**
   * Adds the games it doesn't have and returns them. A game it has is left alone, apart from gaining a side.
   * The settings are saved in the same step, so closing the tab can't separate the two.
   */
  addGames(games: SavedGame[], settings?: (added: SavedGame[], now: Settings) => Partial<Settings>): Promise<SavedGame[]>;
  /** Changes a saved game in one step, so nothing written by another tab gets lost. Gives nothing when it isn't there. */
  change(id: string, to: (game: SavedGame) => SavedGame): Promise<SavedGame | undefined>;
  /** Saves a review and its note, and returns the updated game. */
  saveReview(id: string, review: GameReview): Promise<SavedGame | undefined>;
  review(id: string, depth: number): Promise<GameReview | undefined>;
  settings(): Promise<Settings>;
  /** Changes the settings in one step, so nothing written by another tab gets lost. */
  saveSettings(change: (now: Settings) => Partial<Settings>): Promise<void>;
}

export const NO_SETTINGS: Settings = { job: null, paused: false };

/** Results from another engine version don't count, so they get redone. */
export const hasResult = (game: SavedGame, depth: number) => game.results[depth]?.engine === ENGINE.version;

/** Cuts the engine lines short. They take up most of a review. */
export function trimReview(review: GameReview): GameReview {
  const trim = (line: Line): Line => ({ ...line, pv: line.pv.slice(0, SAVED_LINE) });
  return {
    ...review,
    moves: review.moves.map((move) => {
      const best = trim(move.best);
      return { ...move, best, played: move.played === move.best ? best : trim(move.played) };
    }),
  };
}

export const withResult = (game: SavedGame, review: GameReview): SavedGame => {
  const { problem: _, ...rest } = game;
  return { ...rest, results: { ...game.results, [review.depth]: { engine: review.engine, accuracy: review.accuracy } } };
};

export const withSide = (known: SavedGame, side: Color | undefined): SavedGame | null =>
  side && !known.side ? { ...known, side } : null;

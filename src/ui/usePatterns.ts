import type { Color } from "chess.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { DEPTH } from "../analysis/constants.ts";
import { loadGame } from "../analysis/loadGame.ts";
import { library } from "../library/index.ts";
import type { MyGame } from "../library/library.ts";
import { hasResult, type SavedGame } from "../library/saved.ts";
import { type GameFacts, gameFacts } from "../patterns/facts.ts";
import { findPatterns, type Patterns } from "../patterns/patterns.ts";

/** Kept until the page closes, because reading a game takes a moment. Null when it couldn't be read, which is tried again each time the page is opened. */
const read = new Map<string, GameFacts | null>();
const keyOf = ({ saved, side }: MyGame) => `${saved.id} ${side}`;

export async function readGame({ id, pgn }: SavedGame, side: Color): Promise<GameFacts | null> {
  try {
    // Always the Quick review, because every game has one. Mixing in Full ones would skew the comparison.
    const review = await library.savedReview(id, DEPTH.quick);
    const loaded = loadGame(pgn);
    return review && !("error" in loaded) ? gameFacts(id, loaded.game, review, side) : null;
  } catch {
    // A damaged review can hold a move that can't be played. One game mustn't stop the rest.
    return null;
  }
}

export interface Reading {
  /** One for each reviewed game that has been read so far. */
  facts: GameFacts[];
  complete: boolean;
  done: number;
  total: number;
}

/** Reads what the patterns need from every reviewed game in the list. */
export function useFacts(games: MyGame[]): Reading {
  const reviewed = useMemo(() => games.filter(({ saved }) => hasResult(saved, DEPTH.quick)), [games]);
  const [steps, setSteps] = useState(0);
  const unread = reviewed.filter((game) => !read.has(keyOf(game)));

  useEffect(() => {
    for (const [key, facts] of read) if (!facts) read.delete(key);
  }, []);
  useEffect(() => {
    let open = true;
    const run = async () => {
      for (const game of reviewed) {
        if (!open) return;
        const key = keyOf(game);
        if (read.has(key)) continue;
        read.set(key, await readGame(game.saved, game.side));
        if (open) setSteps((n) => n + 1);
      }
    };
    void run();
    return () => void (open = false);
  }, [reviewed]);

  const facts = useMemo(() => reviewed.map((game) => read.get(keyOf(game))).filter((facts) => !!facts), [reviewed, steps]);
  return { facts, complete: !unread.length, done: reviewed.length - unread.length, total: reviewed.length };
}

/** The patterns in games of one kind, or null while they are still being read, with how many have been and how many couldn't be. */
export function usePatterns(games: MyGame[], kind: string): { patterns: Patterns | null; done: number; total: number; unreadable: number } {
  const { facts, complete, done, total } = useFacts(games);
  const patterns = useMemo(() => (complete ? findPatterns(facts) : null), [facts, complete]);
  const latest = useRef<{ kind: string; patterns: Patterns } | null>(null);
  if (patterns) latest.current = { kind, patterns };
  // While a newly reviewed game is read, the last result stays up.
  return { patterns: patterns ?? (latest.current?.kind === kind ? latest.current.patterns : null), done, total, unreadable: done - facts.length };
}

import type { Color } from "chess.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { DEPTH } from "../analysis/constants.ts";
import { loadGame } from "../analysis/loadGame.ts";
import { library } from "../library/index.ts";
import type { MyGame } from "../library/library.ts";
import { hasResult, type SavedGame } from "../library/saved.ts";
import { type GameFacts, gameFacts } from "../patterns/facts.ts";
import { findPatterns, type Patterns } from "../patterns/patterns.ts";

/** Kept until the page closes, because reading a game takes a moment. Null when it couldn't be read. */
const read = new Map<string, GameFacts | null>();
const keyOf = ({ saved, side }: MyGame) => `${saved.id} ${side}`;

async function readGame({ id, pgn }: SavedGame, side: Color): Promise<GameFacts | null> {
  // Always the Quick review, because every game has one. Mixing in Full ones would skew the comparison.
  const review = await library.savedReview(id, DEPTH.quick).catch(() => undefined);
  const loaded = loadGame(pgn);
  return review && !("error" in loaded) ? gameFacts(id, loaded.game, review, side) : null;
}

/** The patterns in games of one kind, or null while they are still being read, with how many have been. */
export function usePatterns(games: MyGame[], kind: string): { patterns: Patterns | null; done: number; total: number } {
  const reviewed = useMemo(() => games.filter(({ saved }) => hasResult(saved, DEPTH.quick)), [games]);
  const [, setSteps] = useState(0);
  const unread = reviewed.filter((game) => !read.has(keyOf(game)));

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

  const latest = useRef<{ kind: string; patterns: Patterns } | null>(null);
  const complete = !unread.length;
  const patterns = useMemo(
    () => (complete ? findPatterns(reviewed.map((game) => read.get(keyOf(game))).filter((facts) => !!facts)) : null),
    [reviewed, complete],
  );
  if (patterns) latest.current = { kind, patterns };
  // While a newly reviewed game is read, the last result stays up.
  return {
    patterns: patterns ?? (latest.current?.kind === kind ? latest.current.patterns : null),
    done: reviewed.length - unread.length,
    total: reviewed.length,
  };
}

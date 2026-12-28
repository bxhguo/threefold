import type { Color } from "chess.js";
import { useEffect, useState } from "react";
import { analyzeGame, type GameReview, relabel } from "../analysis/analyze.ts";
import { DEPTH, LABEL_RULES } from "../analysis/constants.ts";
import { type Game, gameKey } from "../analysis/game.ts";
import type { Engine } from "../engine/engine.ts";
import { startEngine } from "../engine/worker.ts";
import { library } from "../library/index.ts";

export interface ReviewState {
  /** The Quick result, replaced by the Full one when it finishes. */
  review: GameReview | null;
  /** "reading" is the moment it takes to look for a saved result. */
  stage: "reading" | "quick" | "full" | "done" | "failed";
  /** Half-moves searched in the current stage. */
  done: number;
  problem?: string;
}

const START: ReviewState = { review: null, stage: "reading", done: 0 };

/**
 * Reviews a game at the Quick setting, then at Full, for as long as it stays open.
 * Whatever has been saved before isn't done again, and an example comes with its review.
 */
export function useReview(game: Game, pgn: string, side: Color | null, example?: GameReview): ReviewState & { retry: () => void } {
  const [state, setState] = useState<ReviewState>(example ? { review: example, stage: "done", done: 0 } : START);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (example) return;
    setState(START);
    const id = gameKey(game);
    const release = library.claim(id);
    let open = true;
    let engine: Engine | undefined;
    const update = (change: Partial<ReviewState>) => open && setState((state) => ({ ...state, ...change }));
    // Running out of space shouldn't stop a review from being shown.
    const orNothing = <T,>(work: Promise<T>) => work.catch(() => undefined);

    const run = async () => {
      try {
        await orNothing(library.keep(game, pgn, side));
        const full = await orNothing(library.savedReview(id, DEPTH.full));
        if (full) {
          update({ review: full, stage: "done" });
          if (full.labelRules === LABEL_RULES || !open) return;
          // The saved labels stay if any of this fails.
          engine = await orNothing(startEngine());
          if (!engine || !open) return;
          const review = await orNothing(relabel(game, full, engine));
          if (!review) return;
          update({ review });
          return void (await orNothing(library.saveReview(id, review)));
        }
        const quick = await orNothing(library.savedReview(id, DEPTH.quick));
        update(quick ? { review: quick, stage: "full" } : { stage: "quick" });
        if (!open) return;
        engine = await startEngine();
        for (const stage of quick ? (["full"] as const) : (["quick", "full"] as const)) {
          if (!open) return;
          update({ stage, done: 0 });
          const review = await analyzeGame(game, engine, {
            depth: DEPTH[stage],
            checkGreat: true,
            onProgress: (done) => update({ done }),
          });
          update(stage === "full" ? { review, stage: "done" } : { review });
          await orNothing(library.saveReview(id, review));
        }
      } catch (error) {
        update({ stage: "failed", problem: error instanceof Error ? error.message : String(error) });
      } finally {
        engine?.close();
        // From here on, background reviews can have the processor back.
        release();
      }
    };
    void run();

    return () => {
      open = false;
      engine?.close();
      release();
    };
  }, [game, pgn, side, example, attempt]);

  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

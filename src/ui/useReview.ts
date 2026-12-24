import { useEffect, useState } from "react";
import { analyzeGame, type GameReview } from "../analysis/analyze.ts";
import { DEPTH } from "../analysis/constants.ts";
import { type Game, gameKey } from "../analysis/game.ts";
import type { Engine } from "../engine/engine.ts";
import { startEngine } from "../engine/worker.ts";

export interface ReviewState {
  /** The Quick result, replaced by the Full one when it finishes. */
  review: GameReview | null;
  stage: "quick" | "full" | "done" | "failed";
  /** Half-moves searched in the current stage. */
  done: number;
  problem?: string;
}

/** Full results from this visit, so going back to a game doesn't repeat the work. */
const finished = new Map<string, GameReview>();

const begin = (game: Game): ReviewState => {
  const review = finished.get(gameKey(game));
  return review ? { review, stage: "done", done: 0 } : { review: null, stage: "quick", done: 0 };
};

/** Reviews a game at the Quick setting, then at Full, for as long as it stays open. */
export function useReview(game: Game): ReviewState & { retry: () => void } {
  const [state, setState] = useState(() => begin(game));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const start = begin(game);
    setState(start);
    if (start.stage === "done") return;

    let open = true;
    let engine: Engine | undefined;
    const update = (change: Partial<ReviewState>) => open && setState((state) => ({ ...state, ...change }));

    const run = async () => {
      try {
        engine = await startEngine();
        for (const stage of ["quick", "full"] as const) {
          if (!open) return;
          update({ stage, done: 0 });
          const review = await analyzeGame(game, engine, {
            depth: DEPTH[stage],
            checkGreat: true,
            onProgress: (done) => update({ done }),
          });
          if (stage === "full") finished.set(gameKey(game), review);
          update(stage === "full" ? { review, stage: "done" } : { review });
        }
      } catch (error) {
        update({ stage: "failed", problem: error instanceof Error ? error.message : String(error) });
      } finally {
        engine?.close();
      }
    };
    void run();

    return () => {
      open = false;
      engine?.close();
    };
  }, [game, attempt]);

  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

import { analyzeGame, type GameReview } from "../analysis/analyze.ts";
import { DEPTH } from "../analysis/constants.ts";
import { loadGame } from "../analysis/loadGame.ts";
import type { Engine } from "../engine/engine.ts";
import type { SavedGame } from "./saved.ts";

export interface ReviewerOptions {
  /** Most engines to run at once. */
  engines: number;
  startEngine: () => Promise<Engine>;
  /** The next game that needs a review, leaving out the ones that `busy` says are taken. */
  next: (busy: (id: string) => boolean) => SavedGame | undefined;
  save: (id: string, review: GameReview) => Promise<void>;
  /** Called when a game can't be reviewed, so it isn't tried forever. */
  giveUp: (id: string, problem: string) => Promise<void>;
  onProgress: () => void;
  /** Called when nothing can be reviewed, because the engine won't start or nothing can be saved. */
  onStop: (problem: string) => void;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Reviews saved games at the Quick setting, with several engines that each take one game at a time. */
export class Reviewer {
  private readonly options: ReviewerOptions;
  private engines = 0;
  /** Games being reviewed now, with the half-moves done and a way to stop. */
  private readonly active = new Map<string, { done: number; stop: AbortController }>();
  /** Games the review page is working on. Everything here waits for them, so they get the full speed. */
  private readonly claimed = new Map<string, number>();
  private readonly failures = new Map<string, number>();
  private paused = false;
  /** Closed while paused or while an open game is being worked on. Engines wait at it between moves. */
  private gate: { promise: Promise<void>; open: () => void } | null = null;
  private stopped = false;
  private since = 0;
  private searched = 0;

  constructor(options: ReviewerOptions) {
    this.options = options;
  }

  /** Half-moves done in a game that's being reviewed, or undefined when it isn't. */
  done = (id: string): number | undefined => this.active.get(id)?.done;
  activeIds = (): string[] => [...this.active.keys()];

  /** Half-moves a second since work last started, or null while it's too early to tell. */
  speed(): number | null {
    const seconds = (performance.now() - this.since) / 1000;
    return this.engines && !this.gate && seconds > 5 && this.searched > 40 ? this.searched / seconds : null;
  }

  /** Starts as many engines as there is work for. Safe to call at any time. */
  wake(): void {
    if (this.gate || this.stopped) return;
    if (!this.engines) this.restartClock();
    while (this.engines < this.options.engines && this.options.next(this.isBusy)) void this.runEngine(this.take()!);
  }

  /** Holds every engine at its next move. Nothing done so far is lost unless the page closes. */
  pause(): void {
    this.paused = true;
    this.moveGate();
  }

  resume(): void {
    this.stopped = false;
    this.paused = false;
    this.moveGate();
    this.wake();
  }

  /** Leaves a game to the review page, and waits, until the returned function is called. */
  claim(id: string): () => void {
    this.claimed.set(id, (this.claimed.get(id) ?? 0) + 1);
    this.active.get(id)?.stop.abort();
    this.moveGate();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = this.claimed.get(id)! - 1;
      if (left) this.claimed.set(id, left);
      else this.claimed.delete(id);
      this.moveGate();
      this.wake();
    };
  }

  private moveGate() {
    const closed = this.paused || this.claimed.size > 0;
    if (closed && !this.gate) {
      let open = () => {};
      const promise = new Promise<void>((resolve) => (open = resolve));
      this.gate = { promise, open };
    } else if (!closed && this.gate) {
      this.gate.open();
      this.gate = null;
      this.restartClock();
    }
  }

  private readonly isBusy = (id: string) => this.active.has(id) || this.claimed.has(id);

  private restartClock() {
    this.since = performance.now();
    this.searched = 0;
  }

  /** Takes the next game, straight away, so no other engine can. */
  private take(): SavedGame | undefined {
    if (this.stopped) return undefined;
    const game = this.options.next(this.isBusy);
    if (game) this.active.set(game.id, { done: 0, stop: new AbortController() });
    return game;
  }

  private stop(problem: string) {
    if (this.stopped) return;
    this.stopped = true;
    for (const { stop } of this.active.values()) stop.abort();
    this.options.onStop(problem);
  }

  private async runEngine(first: SavedGame): Promise<void> {
    this.engines++;
    let engine: Engine | undefined;
    try {
      for (let game: SavedGame | undefined = first; game; game = this.take()) {
        try {
          engine ??= await this.options.startEngine();
        } catch (error) {
          this.stop(message(error));
          return;
        } finally {
          if (!engine) this.active.delete(game.id);
        }
        if (!(await this.reviewOne(game, engine))) {
          engine.close();
          engine = undefined;
        }
        this.options.onProgress();
      }
    } finally {
      engine?.close();
      this.engines--;
      this.options.onProgress();
    }
  }

  /** Returns false when the engine should be replaced before the next game. */
  private async reviewOne(game: SavedGame, engine: Engine): Promise<boolean> {
    const { id } = game;
    const progress = this.active.get(id)!;
    const { signal } = progress.stop;
    try {
      const loaded = loadGame(game.pgn);
      if ("error" in loaded) {
        await this.options.giveUp(id, loaded.error);
        return true;
      }
      let review: GameReview;
      try {
        review = await analyzeGame(loaded.game, engine, {
          depth: DEPTH.quick,
          signal,
          pause: () => this.gate?.promise,
          onProgress: (done) => {
            progress.done = done;
            this.searched++;
            this.options.onProgress();
          },
        });
      } catch (error) {
        if (signal.aborted) return true;
        // An engine can run out of memory, so the game gets one more try with a fresh one.
        const failures = (this.failures.get(id) ?? 0) + 1;
        this.failures.set(id, failures);
        if (failures > 1) await this.options.giveUp(id, `The engine stopped: ${message(error)}`);
        return false;
      }
      if (!signal.aborted) await this.options.save(id, review);
      return true;
    } catch (error) {
      this.stop(`Results can't be saved: ${message(error)}`);
      return true;
    } finally {
      this.active.delete(id);
    }
  }
}

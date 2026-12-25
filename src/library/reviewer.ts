import { analyzeGame, type GameReview } from "../analysis/analyze.ts";
import { DEPTH } from "../analysis/constants.ts";
import type { Game } from "../analysis/game.ts";
import { loadGame } from "../analysis/loadGame.ts";
import type { Engine } from "../engine/engine.ts";
import type { PuzzleCheck } from "../practice/puzzles.ts";
import type { SavedGame } from "./saved.ts";

/** A game with what it needs: a review, or its puzzles looked for once it has one. */
export interface Task {
  game: SavedGame;
  work: "review" | "puzzles";
}

interface Pace {
  signal: AbortSignal;
  pause: () => Promise<void> | undefined;
}

export interface ReviewerOptions {
  /** Most engines to run at once. */
  engines: number;
  startEngine: () => Promise<Engine>;
  /** The next game that needs something, leaving out the ones that `busy` says are taken. */
  next: (busy: (id: string) => boolean) => Task | undefined;
  save: (id: string, review: GameReview) => Promise<void>;
  findPuzzles: (id: string, game: Game, engine: Engine, pace: Pace) => Promise<PuzzleCheck>;
  savePuzzles: (id: string, check: PuzzleCheck) => Promise<void>;
  /** Called when a game can't be done, so it isn't tried forever. */
  giveUp: (task: Task, problem: string) => Promise<void>;
  onProgress: () => void;
  /** Called when nothing can be reviewed, because the engine won't start or nothing can be saved. */
  onStop: (problem: string) => void;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Reviews saved games at the Quick setting and looks for puzzles in them, with several engines that each take one game at a time. */
export class Reviewer {
  private readonly options: ReviewerOptions;
  private engines = 0;
  /** Games being reviewed now, with the half-moves done and a way to stop. */
  private readonly active = new Map<string, { done: number; stop: AbortController; work: Task["work"] }>();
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
  private take(): Task | undefined {
    if (this.stopped) return undefined;
    const task = this.options.next(this.isBusy);
    if (!task) return undefined;
    // Looking for puzzles doesn't count towards the speed of reviews.
    if (task.work === "review" && ![...this.active.values()].some(({ work }) => work === "review")) this.restartClock();
    this.active.set(task.game.id, { done: 0, stop: new AbortController(), work: task.work });
    return task;
  }

  private stop(problem: string) {
    if (this.stopped) return;
    this.stopped = true;
    for (const { stop } of this.active.values()) stop.abort();
    this.options.onStop(problem);
  }

  private async runEngine(first: Task): Promise<void> {
    this.engines++;
    let engine: Engine | undefined;
    try {
      for (let task: Task | undefined = first; task; task = this.take()) {
        try {
          engine ??= await this.options.startEngine();
        } catch (error) {
          this.stop(message(error));
          return;
        } finally {
          if (!engine) this.active.delete(task.game.id);
        }
        if (!(await this.doOne(task, engine))) {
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
  private async doOne(task: Task, engine: Engine): Promise<boolean> {
    const { id, pgn } = task.game;
    const progress = this.active.get(id)!;
    const { signal } = progress.stop;
    try {
      const loaded = loadGame(pgn);
      if ("error" in loaded) {
        await this.options.giveUp(task, loaded.error);
        return true;
      }
      const pace: Pace = { signal, pause: () => this.gate?.promise };
      let save: () => Promise<void>;
      try {
        if (task.work === "puzzles") {
          const check = await this.options.findPuzzles(id, loaded.game, engine, pace);
          save = () => this.options.savePuzzles(id, check);
        } else {
          const review = await analyzeGame(loaded.game, engine, {
            ...pace,
            depth: DEPTH.quick,
            onProgress: (done) => {
              progress.done = done;
              this.searched++;
              this.options.onProgress();
            },
          });
          save = () => this.options.save(id, review);
        }
      } catch (error) {
        if (signal.aborted) return true;
        // An engine can run out of memory, so the game gets one more try with a fresh one.
        const failures = (this.failures.get(id) ?? 0) + 1;
        this.failures.set(id, failures);
        if (failures > 1) await this.options.giveUp(task, `The engine stopped: ${message(error)}`);
        return false;
      }
      this.failures.delete(id);
      if (!signal.aborted) await save();
      return true;
    } catch (error) {
      this.stop(`Results can't be saved: ${message(error)}`);
      return true;
    } finally {
      this.active.delete(id);
    }
  }
}

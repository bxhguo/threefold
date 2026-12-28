import type { Color } from "chess.js";
import type { GameReview } from "../analysis/analyze.ts";
import { DEPTH, ENGINE } from "../analysis/constants.ts";
import { type Game, gameKey } from "../analysis/game.ts";
import { endedAt, findSide, type Headers, kindOf, readHeaders } from "../analysis/pgnFile.ts";
import type { Engine } from "../engine/engine.ts";
import { findPuzzles } from "../practice/puzzles.ts";
import { answered } from "../practice/schedule.ts";
import { makeBackup, readBackup } from "./backup.ts";
import { type Asking, chooseGames, gamesInMonth } from "./chessCom.ts";
import { MemoryStore } from "./memoryStore.ts";
import { Reviewer } from "./reviewer.ts";
import { hasResult, type ImportJob, type SavedGame, type Store } from "./saved.ts";

/** A saved game with what the list shows. */
export interface MyGame {
  saved: SavedGame;
  headers: Headers;
  side: Color;
}

export interface ImportState {
  job: ImportJob;
  /** Set while chess.com is refusing or out of reach. */
  waiting?: { seconds: number; why: "busy" | "unreachable" };
  problem?: string;
}

export interface LibraryState {
  /** False until the saved games have been read. */
  ready: boolean;
  /** True when this browser won't save, so everything goes when the page closes. */
  unsaved: boolean;
  usernames: string[];
  /** Saved games where one side is mine, newest first. */
  games: MyGame[];
  importing: ImportState | null;
  paused: boolean;
  /** Another tab is doing the background reviews. */
  elsewhere: boolean;
  /** Why the background reviews stopped. */
  problem: string | null;
  /** Half-moves done in the games being reviewed now. */
  active: ReadonlyMap<string, number>;
  /** Half-moves reviewed a second, once that's known. */
  speed: number | null;
}

export interface LibraryOptions {
  openStore: () => Promise<Store>;
  startEngine: () => Promise<Engine>;
  engines: number;
  readNames: () => string[];
  saveNames: (names: string[]) => void;
  asking?: Asking;
  /** Runs `start` once no other tab is doing background work, and `waiting` if there is one now. */
  whenAlone?: (start: () => void, waiting: () => void) => void;
  /** Messages between tabs. */
  channel?: Pick<BroadcastChannel, "postMessage" | "onmessage">;
  /** Asks the browser not to clear what's saved. */
  keepData?: () => void;
}

type Message = { type: "game"; id: string } | { type: "everything" } | { type: "importing"; importing: ImportState | null };

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The saved games, and the work on them that carries on in the background. */
export class Library {
  private readonly options: LibraryOptions;
  private readonly reviewer: Reviewer;
  private readonly listeners = new Set<() => void>();
  private readonly saved = new Map<string, SavedGame>();
  /** Headers don't change, so each game's are only read once. */
  private readonly headers = new Map<string, Headers>();
  private state: LibraryState;
  private store: Store = new MemoryStore();
  private working = false;
  /** The import being worked on, as it was when its current month was asked for. */
  private fetching: ImportJob | null = null;
  private cancel = new AbortController();
  private due: ReturnType<typeof setTimeout> | undefined;
  /** Done once the saved games have been read. */
  readonly ready: Promise<void>;

  constructor(options: LibraryOptions) {
    this.options = options;
    this.state = {
      ready: false, unsaved: false, usernames: options.readNames(), games: [], importing: null,
      paused: false, elsewhere: false, problem: null, active: new Map(), speed: null,
    };
    this.reviewer = new Reviewer({
      engines: options.engines,
      startEngine: options.startEngine,
      next: (busy) => {
        const free = this.state.games.filter(({ saved }) => !busy(saved.id));
        const review = free.find(({ saved }) => needsReview(saved));
        const puzzles = review ? undefined : free.find(needsPuzzles);
        return review ? { game: review.saved, work: "review" } : puzzles && { game: puzzles.saved, work: "puzzles" };
      },
      save: async (id, review) => void (await this.saveReview(id, review)),
      findPuzzles: async (id, game, engine, pace) => {
        const side = this.sideOf(id, game.headers) ?? "w";
        const review = await this.store.review(id, DEPTH.quick);
        return review ? findPuzzles(game, review, side, engine, pace) : { engine: ENGINE.version, side, found: [], problem: "Its review is missing." };
      },
      savePuzzles: async (id, puzzles) => this.replace(await this.store.change(id, (game) => ({ ...game, puzzles }))),
      giveUp: async ({ game: { id }, work }, problem) => {
        const side = this.state.games.find(({ saved }) => saved.id === id)?.side ?? "w";
        this.replace(await this.store.change(id, (game) =>
          work === "review" ? { ...game, problem } : { ...game, puzzles: { engine: ENGINE.version, side, found: [], problem } }));
      },
      onProgress: () => this.showProgressSoon(),
      onStop: (problem) => this.update({ problem }),
    });
    this.ready = this.start();
  }

  getState = (): LibraryState => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** The side I played: the one with my name, or else the one I picked. `unsaved` is the answer for a game that isn't saved. */
  sideOf(id: string, headers: Headers, unsaved: Color | null = null): Color | null {
    const saved = this.saved.get(id);
    return findSide(headers, this.state.usernames) ?? (saved ? saved.side ?? null : unsaved);
  }

  setUsernames(usernames: string[]) {
    this.options.saveNames(usernames);
    this.update({ usernames, games: this.listGames(usernames) });
    this.tell({ type: "everything" });
    this.wake();
  }

  addUsername(name: string) {
    const { usernames } = this.state;
    if (name.trim() && !usernames.some((known) => sameName(known, name))) this.setUsernames([...usernames, name.trim()]);
  }

  // Importing

  /** Starts an import, or adds it to the one that's running. Fails when it can't be saved. */
  async startImport(username: string, months: string[]) {
    await this.ready;
    this.options.keepData?.();
    this.addUsername(username);
    let job!: ImportJob;
    await this.store.saveSettings((now) => ({ job: (job = withMonths(now.job, username.trim(), months)) }));
    this.showImport({ job });
    // When another tab does the work, it has to pick the import up.
    if (!this.working) this.tell({ type: "everything" });
    this.wake();
  }

  retryImport() {
    const { importing } = this.state;
    if (!importing) return;
    this.showImport({ job: importing.job });
    if (!this.working) this.tell({ type: "everything" });
    this.wake();
  }

  /** Stops an import, or clears away the message about a finished one. */
  async endImport() {
    this.cancelFetch();
    await this.store.saveSettings(() => ({ job: null }));
    this.showImport(null);
    if (!this.working) this.tell({ type: "everything" });
  }

  private cancelFetch() {
    this.cancel.abort();
    this.cancel = new AbortController();
    this.fetching = null;
  }

  private async runImport() {
    if (this.fetching || !this.state.importing?.job.months.length || this.state.importing.problem) return;
    const { signal } = this.cancel;
    let { job } = this.state.importing;
    /** With what has been added to it since. */
    const latest = () => this.state.importing?.job ?? job;
    try {
      while (job.months.length) {
        this.fetching = job;
        const found = chooseGames(
          await gamesInMonth(job.username, job.months[0]!, {
            ...this.options.asking,
            signal,
            onWait: (seconds, why) => this.showImport({ job: latest(), waiting: { seconds, why } }),
          }),
        );
        let next = job;
        const added = await this.store.addGames(found.games, (added, now) => {
          // It may have been stopped in the meantime, here or in another tab.
          if (signal.aborted || !now.job || !sameMonth(now.job, job)) return {};
          next = withoutMonth({
            ...now.job,
            added: now.job.added + added.length,
            known: now.job.known + found.games.length - added.length,
            variants: now.job.variants + found.variants,
            short: now.job.short + found.short,
          });
          return { job: next.months.length ? next : null };
        });
        for (const game of added) this.saved.set(game.id, game);
        this.update({ games: this.listGames() });
        this.tell({ type: "everything" });
        this.reviewer.wake();
        if (signal.aborted || next === job) return;
        job = next;
        this.showImport({ job });
      }
    } catch (error) {
      if (!signal.aborted) this.showImport({ job: latest(), problem: error instanceof Error ? error.message : String(error) });
    } finally {
      if (!signal.aborted) this.fetching = null;
    }
  }

  private showImport(importing: ImportState | null) {
    this.update({ importing });
    this.tell({ type: "importing", importing });
  }

  // Reviews

  async setPaused(paused: boolean) {
    this.update({ paused, problem: null });
    if (paused) this.reviewer.pause();
    else if (this.working) this.reviewer.resume();
    this.showProgress();
    await this.store.saveSettings(() => ({ paused }));
    this.tell({ type: "everything" });
  }

  /** Tries again after the background reviews stopped. */
  retryReviews() {
    this.update({ problem: null });
    if (this.working) this.reviewer.resume();
  }

  /** Saves a game that's been opened, unless it already is, and returns its key. */
  async keep(game: Game, pgn: string, side: Color | null): Promise<string> {
    await this.ready;
    this.options.keepData?.();
    const id = gameKey(game);
    const { headers } = game;
    // A side that follows from my usernames isn't written down, so changing the usernames changes it.
    // A saved game keeps what it has, because a screen from before I changed the side still holds the old one.
    const picked = findSide(headers, this.state.usernames) || (await this.store.game(id)) ? undefined : (side ?? undefined);
    const saved: SavedGame = {
      id, pgn, kind: kindOf(headers.TimeControl), endedAt: endedAt(headers), plies: game.moves.length, results: {}, ...(picked && { side: picked }),
    };
    await this.store.addGames([saved]);
    this.replace(await this.store.game(id));
    return id;
  }

  /** Writes down the side I say I played, or that I played neither, in place of what I said before. */
  async pickSide(game: Game, pgn: string, side: Color | null) {
    const id = await this.keep(game, pgn, side);
    this.replace(await this.store.change(id, ({ side: _, ...saved }) => ({ ...saved, ...(side && { side }) })));
  }

  async savedReview(id: string, depth: number): Promise<GameReview | undefined> {
    await this.ready;
    const game = this.saved.get(id);
    return game && hasResult(game, depth) ? this.store.review(id, depth) : undefined;
  }

  async saveReview(id: string, review: GameReview) {
    this.replace(await this.store.saveReview(id, review));
  }

  /** Writes down an answer to the puzzle at a half-move of a game. */
  async practise(id: string, ply: number, right: boolean) {
    await this.ready;
    this.options.keepData?.();
    this.replace(await this.store.change(id, (game) => ({
      ...game,
      practice: { ...game.practice, [ply]: answered(game.practice?.[ply], right, Date.now()) },
    })));
  }

  /** Leaves a game to the review page, and holds background work, until the returned function is called. */
  claim = (id: string) => this.reviewer.claim(id);

  // Backups

  makeBackup = async (): Promise<Blob> => {
    await this.ready;
    return makeBackup(this.store, this.state.usernames);
  };

  /** Adds everything in a backup that isn't here yet. Throws with what's wrong in plain words. */
  async restore(text: string): Promise<{ games: number; reviews: number }> {
    const backup = readBackup(text);
    await this.ready;
    this.options.keepData?.();
    const added = await this.store.addGames(backup.games);
    // Before anything else can fail, because games only show up under my usernames.
    for (const name of backup.usernames) this.addUsername(name);
    let reviews = 0;
    try {
      for (const { id, review } of backup.reviews) {
        const game = await this.store.game(id);
        if (!game || hasResult(game, review.depth) || (game.results[review.depth] && review.engine !== ENGINE.version)) continue;
        await this.store.saveReview(id, review);
        reviews++;
      }
      for (const { id, puzzles, practice } of backup.games) {
        if (puzzles || practice) {
          await this.store.change(id, (game) => ({
            ...game,
            ...((game.puzzles ?? puzzles) && { puzzles: game.puzzles ?? puzzles }),
            ...((game.practice ?? practice) && { practice: { ...practice, ...game.practice } }),
          }));
        }
      }
    } catch (cause) {
      throw new Error("Only part of that backup could be saved. This browser may be out of space. Restoring it again carries on from there.", { cause });
    } finally {
      await this.reload();
      this.tell({ type: "everything" });
      this.wake();
    }
    return { games: added.length, reviews };
  }

  // Shared plumbing

  private async start() {
    try {
      this.store = await this.options.openStore();
      await this.reload();
    } catch {
      this.store = new MemoryStore();
      this.update({ unsaved: true });
    }
    this.update({ ready: true });
    const { channel, whenAlone = (start) => start() } = this.options;
    if (channel) channel.onmessage = (event: MessageEvent<Message>) => void this.hear(event.data);
    whenAlone(
      () => {
        this.working = true;
        this.update({ elsewhere: false });
        // The tab that did the work before may have got further than this one knows.
        void this.reload().then(() => this.wake());
      },
      () => this.update({ elsewhere: true }),
    );
  }

  private async reload() {
    const [games, { job, paused }] = await Promise.all([this.store.games(), this.store.settings()]);
    this.saved.clear();
    for (const game of games) this.saved.set(game.id, game);
    const usernames = this.options.readNames();
    this.update({
      usernames,
      games: this.listGames(usernames),
      paused,
      ...(job && !this.fetching && { importing: { job } }),
    });
    if (paused) this.reviewer.pause();
  }

  private async hear(message: Message) {
    if (message.type === "game") this.replace(await this.store.game(message.id), false);
    else if (message.type === "importing") this.update({ importing: message.importing });
    else {
      const { paused } = this.state;
      const { job } = await this.store.settings();
      if (this.fetching && !(job && sameMonth(job, this.fetching))) {
        this.cancelFetch();
        this.update({ importing: null });
      }
      await this.reload();
      if (paused && !this.state.paused && this.working) this.reviewer.resume();
      this.wake();
    }
  }

  private tell(message: Message) {
    this.options.channel?.postMessage(message);
  }

  /** Starts whatever is waiting to be done, if this is the tab that does it. */
  private wake() {
    if (!this.working) return;
    void this.runImport();
    this.reviewer.wake();
    this.showProgressSoon();
  }

  private replace(game: SavedGame | undefined, tell = true) {
    if (!game) return;
    this.saved.set(game.id, game);
    this.update({ games: this.listGames(), ...this.progress() });
    if (tell) this.tell({ type: "game", id: game.id });
  }

  private listGames(usernames = this.state.usernames): MyGame[] {
    const mine: MyGame[] = [];
    for (const saved of this.saved.values()) {
      let headers = this.headers.get(saved.id);
      if (!headers) this.headers.set(saved.id, (headers = readHeaders(saved.pgn)));
      const side = findSide(headers, usernames) ?? saved.side;
      if (side) mine.push({ saved, headers, side });
    }
    return mine.sort((a, b) => b.saved.endedAt - a.saved.endedAt);
  }

  private progress() {
    return {
      active: new Map(this.reviewer.activeIds().map((id) => [id, this.reviewer.done(id) ?? 0])),
      speed: this.reviewer.speed(),
    };
  }

  private showProgress() {
    clearTimeout(this.due);
    this.due = undefined;
    this.update(this.progress());
  }

  /** Several engines report many times a second, so the page is told at most four times. */
  private showProgressSoon() {
    this.due ??= setTimeout(() => this.showProgress(), 250);
  }

  private update(change: Partial<LibraryState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }
}

const sameMonth = (a: ImportJob, b: ImportJob) => a.username === b.username && a.months[0] === b.months[0];

/** Adds months to an unfinished import, or starts one. Months that are still waiting aren't fetched twice. */
function withMonths(job: ImportJob | null, username: string, months: string[]): ImportJob {
  if (!job) return { username, months, total: months.length, added: 0, known: 0, variants: 0, short: 0 };
  const { later = [] } = job;
  const waiting = [job, ...later].flatMap((part) => (sameName(part.username, username) ? part.months : []));
  const fresh = months.filter((month) => !waiting.includes(month));
  return fresh.length ? { ...job, total: job.total + fresh.length, later: [...later, { username, months: fresh }] } : job;
}

/** Takes off the month that's done, and moves on to what was asked for later. */
function withoutMonth(job: ImportJob): ImportJob {
  const months = job.months.slice(1);
  const [next, ...later] = job.later ?? [];
  return months.length || !next ? { ...job, months } : { ...job, ...next, later };
}

/** Months an import still has to fetch. */
export const monthsLeft = ({ months, later = [] }: ImportJob) => [{ months }, ...later].reduce((sum, part) => sum + part.months.length, 0);

/** Whether a reviewed game still has to be looked at for puzzles. */
export const needsPuzzles = ({ saved, side }: MyGame) =>
  hasResult(saved, DEPTH.quick) && !(saved.puzzles?.engine === ENGINE.version && saved.puzzles.side === side);

export const needsReview = (game: SavedGame) => !game.problem && !hasResult(game, DEPTH.quick);

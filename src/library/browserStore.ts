import type { GameReview } from "../analysis/analyze.ts";
import { NO_SETTINGS, type SavedGame, type Settings, type Store, trimReview, withResult, withSide } from "./saved.ts";

const NAME = "threefold";
const VERSION = 1;
const STORES = ["games", "reviews", "settings"] as const;

const answer = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

function openDatabase(): Promise<IDBDatabase> {
  const request = indexedDB.open(NAME, VERSION);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("games", { keyPath: "id" });
    // Reviews are kept apart from the games, under [id, depth], because they are far bigger.
    request.result.createObjectStore("reviews");
    request.result.createObjectStore("settings");
  };
  return answer(request);
}

type Stores = Record<(typeof STORES)[number], IDBObjectStore>;

/** Games and reviews in IndexedDB. */
export class BrowserStore implements Store {
  private readonly database: IDBDatabase;

  private constructor(database: IDBDatabase) {
    this.database = database;
    // Lets a newer version of the app in another tab upgrade the database.
    database.onversionchange = () => database.close();
  }

  /** Fails when the browser doesn't allow saving, as some private windows don't. */
  static async open(): Promise<BrowserStore> {
    return new BrowserStore(await openDatabase());
  }

  games() {
    return this.read<SavedGame[]>(({ games }) => games.getAll());
  }
  game(id: string) {
    return this.read<SavedGame | undefined>(({ games }) => games.get(id));
  }
  review(id: string, depth: number) {
    return this.read<GameReview | undefined>(({ reviews }) => reviews.get([id, depth]));
  }

  addGames(games: SavedGame[], settings?: (added: SavedGame[], now: Settings) => Partial<Settings>) {
    return this.write(async (stores) => {
      const added: SavedGame[] = [];
      for (const game of games) {
        const known = await answer<SavedGame | undefined>(stores.games.get(game.id));
        const next = known ? withSide(known, game.side) : game;
        if (next) stores.games.put(next);
        if (!known) added.push(game);
      }
      if (settings) await this.changeSettings(stores, (now) => settings(added, now));
      return added;
    });
  }

  change(id: string, to: (game: SavedGame) => SavedGame) {
    return this.write(async (stores) => {
      const game = await answer<SavedGame | undefined>(stores.games.get(id));
      if (!game) return undefined;
      const next = to(game);
      stores.games.put(next);
      return next;
    });
  }

  saveReview(id: string, review: GameReview) {
    return this.write(async (stores) => {
      const game = await answer<SavedGame | undefined>(stores.games.get(id));
      if (!game) return undefined;
      const next = withResult(game, review);
      stores.reviews.put(trimReview(review), [id, review.depth]);
      stores.games.put(next);
      return next;
    });
  }

  async settings(): Promise<Settings> {
    return this.write((stores) => this.readSettings(stores));
  }
  async saveSettings(change: (now: Settings) => Partial<Settings>) {
    await this.write((stores) => this.changeSettings(stores, change));
  }

  private async readSettings({ settings }: Stores): Promise<Settings> {
    return {
      job: (await answer<Settings["job"] | undefined>(settings.get("job"))) ?? NO_SETTINGS.job,
      paused: (await answer<boolean | undefined>(settings.get("paused"))) ?? NO_SETTINGS.paused,
    };
  }
  private async changeSettings(stores: Stores, change: (now: Settings) => Partial<Settings>) {
    for (const [name, value] of Object.entries(change(await this.readSettings(stores)))) stores.settings.put(value, name);
  }

  private stores(transaction: IDBTransaction) {
    return Object.fromEntries(STORES.map((name) => [name, transaction.objectStore(name)])) as Stores;
  }

  private read<T>(ask: (stores: Stores) => IDBRequest): Promise<T> {
    return answer<T>(ask(this.stores(this.database.transaction(STORES))));
  }

  /** Everything `work` writes is saved together, or not at all. */
  private async write<T>(work: (stores: Stores) => Promise<T>): Promise<T> {
    const transaction = this.database.transaction(STORES, "readwrite");
    const finished = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    try {
      const result = await work(this.stores(transaction));
      await finished;
      return result;
    } catch (error) {
      finished.catch(() => {});
      try {
        transaction.abort();
      } catch {
        // It had already stopped by itself.
      }
      throw transaction.error ?? error;
    }
  }
}

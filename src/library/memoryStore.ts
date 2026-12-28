import type { GameReview } from "../analysis/analyze.ts";
import { NO_SETTINGS, type SavedGame, type Settings, type Store, trimReview, withResult, withSide } from "./saved.ts";

/** Keeps everything until the page closes, for browsers that won't save, and for tests. */
export class MemoryStore implements Store {
  private readonly saved = new Map<string, SavedGame>();
  private readonly reviews = new Map<string, GameReview>();
  private current = NO_SETTINGS;

  async games() {
    return [...this.saved.values()];
  }
  async game(id: string) {
    return this.saved.get(id);
  }
  async addGames(games: SavedGame[], settings?: (added: SavedGame[], now: Settings) => Partial<Settings>) {
    const added: SavedGame[] = [];
    for (const game of games) {
      const known = this.saved.get(game.id);
      const next = known ? withSide(known, game.side) : game;
      if (next) this.saved.set(game.id, next);
      if (!known) added.push(game);
    }
    if (settings) await this.saveSettings((now) => settings(added, now));
    return added;
  }
  async change(id: string, to: (game: SavedGame) => SavedGame) {
    const game = this.saved.get(id);
    return game && this.put(to(game));
  }
  async saveReview(id: string, review: GameReview) {
    const game = this.saved.get(id);
    if (!game) return undefined;
    this.reviews.set(`${id} ${review.depth}`, trimReview(review));
    return this.put(withResult(game, review));
  }
  async review(id: string, depth: number) {
    return this.reviews.get(`${id} ${depth}`);
  }
  async settings() {
    return this.current;
  }
  async saveSettings(change: (now: Settings) => Partial<Settings>) {
    this.current = { ...this.current, ...change(this.current) };
  }

  private put(game: SavedGame) {
    this.saved.set(game.id, game);
    return game;
  }
}

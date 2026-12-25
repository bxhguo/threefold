import type { GameReview } from "../analysis/analyze.ts";
import { DEPTH } from "../analysis/constants.ts";
import { KINDS } from "../analysis/pgnFile.ts";
import type { SavedGame, Store } from "./saved.ts";

const APP = "threefold";
const VERSION = 1;

export interface Backup {
  usernames: string[];
  games: SavedGame[];
  reviews: { id: string; review: GameReview }[];
}

/** Everything in one JSON file. It's built in pieces, because the whole text can be very long. */
export async function makeBackup(store: Store, usernames: string[]): Promise<Blob> {
  const games = await store.games();
  const parts: string[] = [`{"app":"${APP}","version":${VERSION},"savedAt":${JSON.stringify(new Date().toISOString())},"usernames":${JSON.stringify(usernames)},\n"games":[`];
  games.forEach(({ results: _, ...game }, i) => parts.push(`${i ? "," : ""}\n${JSON.stringify(game)}`));
  parts.push('],\n"reviews":[');
  let first = true;
  for (const { id, results } of games) {
    for (const depth of Object.keys(results).map(Number)) {
      const review = await store.review(id, depth);
      if (!review) continue;
      parts.push(`${first ? "" : ","}\n${JSON.stringify({ id, review })}`);
      first = false;
    }
  }
  parts.push("]}\n");
  return new Blob(parts, { type: "application/json" });
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function isGame(value: unknown): value is Omit<SavedGame, "results"> {
  return isRecord(value) && typeof value.id === "string" && typeof value.pgn === "string" && typeof value.endedAt === "number"
    && typeof value.plies === "number"
    && KINDS.some((kind) => kind === value.kind) && [undefined, "w", "b"].includes(value.side as string | undefined);
}

function isReview(value: unknown, plies: number): value is GameReview {
  const isLine = (line: unknown) => isRecord(line) && typeof line.cp === "number" && Array.isArray(line.pv);
  return isRecord(value) && typeof value.engine === "string" && Object.values(DEPTH).some((depth) => depth === value.depth)
    && isRecord(value.accuracy) && isRecord(value.opening)
    && Array.isArray(value.whiteWin) && value.whiteWin.length === plies + 1
    && Array.isArray(value.moves) && value.moves.length === plies
    && value.moves.every((move) => isRecord(move) && typeof move.loss === "number" && isLine(move.best) && isLine(move.played));
}

/** Reads a backup, or throws with what's wrong in plain words. */
export function readBackup(text: string): Backup {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    file = null;
  }
  if (!isRecord(file) || file.app !== APP || !Array.isArray(file.games) || !Array.isArray(file.reviews)) {
    throw new Error("That isn't a Threefold backup.");
  }
  if (typeof file.version !== "number" || file.version > VERSION) {
    throw new Error("This backup comes from a newer version of Threefold. Reload the page and try again.");
  }
  const games = file.games.filter(isGame).map((game): SavedGame => {
    const { id, pgn, kind, endedAt, plies, side, problem } = game;
    return { id, pgn, kind, endedAt, plies, results: {}, ...(side && { side }), ...(typeof problem === "string" && { problem }) };
  });
  if (games.length !== file.games.length) throw new Error("This backup is damaged, so nothing was restored.");
  const plies = new Map(games.map((game) => [game.id, game.plies]));
  const reviews = file.reviews.filter(
    (entry): entry is Backup["reviews"][number] => isRecord(entry) && typeof entry.id === "string" && isReview(entry.review, plies.get(entry.id) ?? -1),
  );
  if (reviews.length !== file.reviews.length) throw new Error("This backup is damaged, so nothing was restored.");
  const usernames = Array.isArray(file.usernames) ? file.usernames.filter((name) => typeof name === "string") : [];
  return { usernames, games, reviews };
}

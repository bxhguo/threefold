import { MIN_PLIES } from "../analysis/constants.ts";
import { countPlies, type Kind, KINDS, kindOf, readHeaders } from "../analysis/pgnFile.ts";
import type { SavedGame } from "./saved.ts";

const API = "https://api.chess.com/pub/player/";
/** Seconds to wait before each new try when chess.com refuses or can't be reached. */
const WAITS = [5, 15, 30, 60];

export interface Asking {
  fetch?: typeof fetch;
  sleep?: (seconds: number) => Promise<void>;
  /** Told how long it will wait, and why. */
  onWait?: (seconds: number, why: "busy" | "unreachable") => void;
  signal?: AbortSignal;
}

/** The parts of an API game that get used. Only `rules` is there for every game. */
export interface ApiGame {
  rules: string;
  uuid?: string;
  pgn?: string;
  time_class?: string;
  end_time?: number;
}

const wait = (seconds: number) => new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000));

/** Fetches one address, waiting and trying again when needed. Null when chess.com has nothing there. */
async function ask(url: string, { fetch = globalThis.fetch.bind(globalThis), sleep = wait, onWait, signal }: Asking): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    let response: Response | null = null;
    try {
      response = await fetch(url, { signal });
      if (response.ok) return await response.json();
    } catch (error) {
      // A refusal without the right headers also ends up here, so it gets the same patience.
      signal?.throwIfAborted();
      if (response?.ok && error instanceof SyntaxError) throw new Error("Chess.com sent something that couldn't be read. Try again later.");
    }
    if (response?.status === 404 || response?.status === 410) return null;
    const busy = response !== null && !response.ok;
    if (busy && response!.status !== 429 && response!.status < 500) throw new Error(`Chess.com refused the request (${response!.status}).`);
    const seconds = Math.max(WAITS[attempt] ?? 0, Math.min(300, Number(response?.headers.get("Retry-After")) || 0));
    if (WAITS[attempt] === undefined) {
      throw new Error(busy ? "Chess.com is still too busy to answer. Try again in a few minutes." : "Chess.com can't be reached. Check your connection.");
    }
    onWait?.(seconds, busy ? "busy" : "unreachable");
    await sleep(seconds);
  }
}

const player = (username: string) => API + encodeURIComponent(username.trim().toLowerCase());

/** The months a player has games in, such as "2026/12", newest first. */
export async function monthsWithGames(username: string, options: Asking = {}): Promise<string[]> {
  const answer = (await ask(`${player(username)}/games/archives`, options)) as { archives?: string[] } | null;
  if (!answer) throw new Error(`Chess.com has no player called ${username.trim()}.`);
  return (answer.archives ?? []).map((url) => url.match(/\d{4}\/\d{2}$/)?.[0]).filter((month) => month !== undefined).sort().reverse();
}

export async function gamesInMonth(username: string, month: string, options: Asking = {}): Promise<ApiGame[]> {
  const answer = (await ask(`${player(username)}/games/${month}`, options)) as { games?: ApiGame[] } | null;
  return answer?.games ?? [];
}

/** Turns a month into games worth saving, and counts what was left out. */
export function chooseGames(games: ApiGame[]): { games: SavedGame[]; variants: number; short: number } {
  const chosen: SavedGame[] = [];
  let variants = 0;
  let short = 0;
  for (const { rules, uuid, pgn, time_class, end_time } of games) {
    if (rules !== "chess" || !uuid || !pgn) {
      variants++;
      continue;
    }
    const plies = countPlies(pgn);
    if (plies < MIN_PLIES) {
      short++;
      continue;
    }
    const kind = KINDS.includes(time_class as Kind) ? (time_class as Kind) : kindOf(readHeaders(pgn).TimeControl);
    chosen.push({ id: uuid.toLowerCase(), pgn, kind, endedAt: end_time ?? 0, plies, results: {} });
  }
  return { games: chosen, variants, short };
}

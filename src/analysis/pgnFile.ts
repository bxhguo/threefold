import type { Color } from "chess.js";

export type Headers = Record<string, string>;

/** Splits a file into games at each [Event line, because chess.js reads only one at a time. */
export function splitGames(text: string): string[] {
  return text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split(/^(?=[ \t]*\[Event\s+")/m)
    .map((game) => game.trim())
    .filter(Boolean);
}

/** Reads the headers alone, which is much faster than reading the moves of a whole month. */
export function readHeaders(pgn: string): Headers {
  const headers: Headers = {};
  for (const [, name, value] of pgn.matchAll(/^[ \t]*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]/gm)) {
    headers[name!] = value!.replace(/\\(.)/g, "$1");
  }
  return headers;
}

/** Half-moves in one game, without playing through them. */
export function countPlies(pgn: string): number {
  const moves = pgn
    .replace(/^[ \t]*\[.*\][ \t]*$/gm, "")
    .replace(/\{[^}]*\}/g, " ")
    .replace(/\d+\.+/g, " ")
    .replace(/(1-0|0-1|1\/2-1\/2|\*)\s*$/, "")
    .trim();
  return moves ? moves.split(/\s+/).length : 0;
}

/** When the game ended, or else began, in seconds since 1970. 0 when the headers don't say. */
export function endedAt(headers: Headers): number {
  const read = (date?: string, time = "00:00:00") => Date.parse(`${date?.replaceAll(".", "-")}T${time}Z`) / 1000;
  return read(headers.EndDate, headers.EndTime) || read(headers.UTCDate, headers.UTCTime) || read(headers.Date) || 0;
}

/** The side whose name is one of mine, or null when neither is, or both are. */
export function findSide(headers: Headers, usernames: string[]): Color | null {
  const mine = new Set(usernames.map((name) => name.trim().toLowerCase()));
  const white = mine.has((headers.White ?? "").toLowerCase());
  const black = mine.has((headers.Black ?? "").toLowerCase());
  return white === black ? null : white ? "w" : "b";
}

export const KINDS = ["bullet", "blitz", "rapid", "daily", "other"] as const;
export type Kind = (typeof KINDS)[number];
export const kindName: Record<Kind, string> = { bullet: "Bullet", blitz: "Blitz", rapid: "Rapid", daily: "Daily", other: "Other" };

const readTimeControl = (timeControl: string | undefined) => {
  const match = timeControl?.match(/^(\d+)(?:\+(\d+))?$/);
  return match ? { base: Number(match[1]), increment: Number(match[2] ?? 0) } : null;
};

/** Chess.com's groups, by the time each player gets for 40 moves: under 3 minutes, and under 10. */
export function kindOf(timeControl: string | undefined): Kind {
  if (timeControl?.includes("/")) return "daily";
  const clock = readTimeControl(timeControl);
  if (!clock) return "other";
  const seconds = clock.base + 40 * clock.increment;
  return seconds < 180 ? "bullet" : seconds < 600 ? "blitz" : "rapid";
}

/** 3+2, from 180+2. */
export function describeClock(timeControl: string | undefined): string | null {
  const clock = readTimeControl(timeControl);
  return clock && `${clock.base % 60 ? `${clock.base}s` : clock.base / 60}+${clock.increment}`;
}

/** Blitz 3+2, from 180+2. */
export function describeTimeControl(timeControl: string | undefined): string | null {
  const kind = kindOf(timeControl);
  return kind === "other" ? null : [kindName[kind], describeClock(timeControl)].filter(Boolean).join(" ");
}

/** Seconds on both clocks at the start, or null for daily games and unknown time controls. */
export const startingClock = (timeControl: string | undefined): number | null =>
  /^\d+(\+\d+)?$/.test(timeControl ?? "") ? parseInt(timeControl!, 10) : null;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function describeDate(headers: Headers, short = false): string | null {
  const date = (headers.Date ?? headers.UTCDate)?.match(/^(\d{4})\.(\d{2})\.(\d{2})$/);
  const month = date && MONTHS[Number(date[2]) - 1];
  if (!month) return null;
  return short ? `${Number(date[3])} ${month.slice(0, 3)}` : `${Number(date[3])} ${month} ${date[1]}`;
}

/** "December 2026", from "2026/12" or "2026.12". */
export const describeMonth = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

/** "White won by checkmate", using chess.com's Termination header when it is there. */
export function describeResult(headers: Headers): string | null {
  const { Result, Termination = "", White, Black } = headers;
  const winner = Result === "1-0" ? "White" : Result === "0-1" ? "Black" : null;
  const name = winner === "White" ? White : Black;
  if (winner && name && Termination.startsWith(`${name} won `)) return `${winner}${Termination.slice(name.length)}`;
  if (winner) return `${winner} won`;
  if (Result === "1/2-1/2") return Termination.startsWith("Game drawn ") ? `Draw${Termination.slice("Game drawn".length)}` : "Draw";
  return null;
}

/** The opening family as chess.com names it in ECOUrl, or from an Opening header. */
export function describeOpening(headers: Headers): string | null {
  const words = headers.ECOUrl?.split("/").pop()?.split("-") ?? [];
  const end = words.findIndex((word) => /^(Opening|Defense|Game|Gambit|Attack|System)$/.test(word));
  if (end >= 0) {
    // The address leaves out the apostrophes.
    return words.slice(0, end + 1).join(" ").replace(/\b(King|Queen|Bishop|Bird|Petrov|Alekhine|Owen|Anderssen)s\b/g, "$1's").replace(/^Van t /, "Van 't ");
  }
  return headers.Opening && headers.Opening !== "?" ? headers.Opening.split(":")[0]! : null;
}

export type Outcome = "Won" | "Lost" | "Draw";

export function outcomeFor(side: Color, headers: Headers): Outcome | null {
  if (headers.Result === "1/2-1/2") return "Draw";
  if (headers.Result === "1-0") return side === "w" ? "Won" : "Lost";
  if (headers.Result === "0-1") return side === "b" ? "Won" : "Lost";
  return null;
}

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

/** The side whose name is one of mine, or null when neither is, or both are. */
export function findSide(headers: Headers, usernames: string[]): Color | null {
  const mine = new Set(usernames.map((name) => name.trim().toLowerCase()));
  const white = mine.has((headers.White ?? "").toLowerCase());
  const black = mine.has((headers.Black ?? "").toLowerCase());
  return white === black ? null : white ? "w" : "b";
}

/** Blitz 3+2, from 180+2. The cut-offs are chess.com's: under 3 minutes, and under 10. */
export function describeTimeControl(timeControl: string | undefined): string | null {
  if (timeControl?.includes("/")) return "Daily";
  const match = timeControl?.match(/^(\d+)(?:\+(\d+))?$/);
  if (!match) return null;
  const base = Number(match[1]);
  const speed = base < 180 ? "Bullet" : base < 600 ? "Blitz" : "Rapid";
  const minutes = base % 60 ? `${base}s` : `${base / 60}`;
  return `${speed} ${minutes}+${match[2] ?? 0}`;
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

/** The opening family from chess.com's ECOUrl, or from an Opening header. */
export function describeOpening(headers: Headers): string | null {
  if (headers.Opening && headers.Opening !== "?") return headers.Opening.split(":")[0]!;
  const words = headers.ECOUrl?.split("/").pop()?.split("-") ?? [];
  const end = words.findIndex((word) => /^(Opening|Defense|Game|Gambit|Attack|System)$/.test(word));
  return end < 0 ? null : words.slice(0, end + 1).join(" ");
}

export type Outcome = "Won" | "Lost" | "Draw";

export function outcomeFor(side: Color, headers: Headers): Outcome | null {
  if (headers.Result === "1/2-1/2") return "Draw";
  if (headers.Result === "1-0") return side === "w" ? "Won" : "Lost";
  if (headers.Result === "0-1") return side === "b" ? "Won" : "Lost";
  return null;
}

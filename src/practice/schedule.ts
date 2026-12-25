import { PRACTICE } from "../analysis/constants.ts";

/** How practice is going with one puzzle. A puzzle that hasn't been tried has none. */
export interface Progress {
  /** Times solved since the last wrong answer. */
  solved: number;
  /** When it comes back, in milliseconds since 1970. Null once it has retired. */
  due: number | null;
  /** When it was last answered. */
  last: number;
}

/** Midnight at the start of the day some days on, so a puzzle solved late one evening is ready the next morning. */
export function startOfDay(now: number, days = 0): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime();
}

/** A right answer moves a puzzle one step along the schedule, and a wrong one sends it back to the start. */
export function answered(progress: Progress | undefined, right: boolean, now: number): Progress {
  if (!right) return { solved: 0, due: now, last: now };
  const solved = (progress?.solved ?? 0) + 1;
  const days = PRACTICE.days[solved - 1];
  return { solved, due: days === undefined ? null : startOfDay(now, days), last: now };
}

export const isRetired = (progress: Progress | undefined) => progress?.due === null;
export const isDue = (progress: Progress | undefined, now: number) => !progress || (progress.due !== null && progress.due <= now);

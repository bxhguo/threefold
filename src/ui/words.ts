import type { Color } from "chess.js";
import type { MoveReview } from "../analysis/analyze.ts";
import type { MarkId } from "./art.tsx";

export const markOf = (move: MoveReview): MarkId => move.label ?? move.grade;
export const isError = (move: MoveReview) => move.grade === "mistake" || move.grade === "blunder";

/** The number written before a half-move: "8." for White and "8..." for Black. */
export const moveNumber = (ply: number, first: Color) => {
  const index = first === "w" ? ply : ply + 1;
  return `${Math.floor(index / 2) + 1}${index % 2 ? "..." : "."}`;
};

export const verdict: Record<MarkId, string> = {
  brilliant: "is brilliant",
  great: "is a great move",
  best: "is the best move",
  excellent: "is excellent",
  good: "is good",
  book: "is a book move",
  forced: "is forced",
  inaccuracy: "is an inaccuracy",
  mistake: "is a mistake",
  blunder: "is a blunder",
  miss: "is a miss",
};

export function formatClock(seconds: number): string {
  const whole = Math.floor(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  const [h, m, s] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60];
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

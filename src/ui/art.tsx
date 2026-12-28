// Original artwork, drawn for this app.
import type { ReactNode } from "react";
import type { Grade } from "../analysis/analyze.ts";
import type { Label } from "../analysis/labels.ts";

export type MarkId = Grade | Label;

const Foot = () => <path className="b" d="M27 79h46a4 4 0 0 1 4 4v5a3 3 0 0 1-3 3H26a3 3 0 0 1-3-3v-5a4 4 0 0 1 4-4z" />;

/** Flat shapes on one shared foot, each on a 100 x 100 square. */
const PIECES: Record<string, ReactNode> = {
  P: <path className="b" d="M50 24a14 14 0 0 1 9 24.700c1 11 5 19 9 30.300H32c4-11.300 8-19.300 9-30.300A14 14 0 0 1 50 24z" />,
  R: <><path className="b" d="M27 20h12v9h6v-9h10v9h6v-9h12v20l-8 7 3 32H32l3-32-8-7z" /><path className="d" d="M36 47h28" /></>,
  N: <><path className="b" d="M31 79c0-16 13-22 16-33-6 5-12 7-17 10-6 3-12-3-9-9l14-19 1-14c7 1 12 4 15 8 19 2 30 24 25 57z" /><path className="d" d="M56 34c8 7 11 18 10 33" /><circle className="e" cx="41" cy="34" r="3.200" /></>,
  B: <><path className="b" d="M50 20c13 10 20 21 16 32-2 5-5 7-6 10l5 17H35l5-17c-1-3-4-5-6-10-4-11 3-22 16-32z" /><circle className="b" cx="50" cy="15" r="5.500" /><path className="d" d="M52 47l9-13M39 62h22" /></>,
  Q: <><path className="b" d="M20 33l14 20 3-27 13 24 13-24 3 27 14-20-9 46H29z" /><circle className="b" cx="19" cy="29" r="5.500" /><circle className="b" cx="37" cy="21" r="5.500" /><circle className="b" cx="63" cy="21" r="5.500" /><circle className="b" cx="81" cy="29" r="5.500" /><path className="d" d="M32 67h36" /></>,
  K: <><path className="b" d="M46 8h8v7h7v8h-7v10h-8V23h-7v-8h7z" /><path className="b" d="M50 42c6-14 30-15 31 3 1 14-12 20-14 34H33c-2-14-15-20-14-34 1-18 25-17 31-3z" /><path className="d" d="M50 45v22M35 67h30" /></>,
};

/** @param code colour and piece, such as wK */
export const Piece = ({ code }: { code: string }) => (
  <svg className={`pc ${code[0]}p`} viewBox="0 0 100 100" aria-hidden="true">
    {PIECES[code[1]!]}
    <Foot />
  </svg>
);

export const boardPieces = Object.fromEntries(
  ["w", "b"].flatMap((color) => Object.keys(PIECES).map((type) => [color + type, () => <Piece code={color + type} />])),
);

// The outline says good, neutral or bad, and the sign inside is the usual chess annotation.
const SHAPES = {
  diamond: <path d="M12 1.200L22.800 12 12 22.800 1.200 12z" />,
  circle: <circle cx="12" cy="12" r="10" />,
  ring: <circle cx="12" cy="12" r="8.500" className="hollow" />,
  page: <path d="M4 2.500h11.500L20.500 7.500v14H4z" />,
  drop: <path d="M2.500 2.500h19v11L12 22.500 2.500 13.500z" />,
  square: <rect x="2.500" y="2.500" width="19" height="19" rx="3" />,
};
const text = (sign: string, y = 16.2) => <text x="12" y={y} className="t">{sign}</text>;
const line = (d: string) => <path className="s" d={d} />;
const dot = <circle className="f" cx="12" cy="12" r="3" />;

const MARKS: Record<MarkId, [shape: keyof typeof SHAPES, sign: ReactNode, name: string]> = {
  brilliant: ["diamond", text("!!"), "Brilliant"],
  great: ["diamond", text("!"), "Great"],
  best: ["circle", line("M7.500 12.500l3 3 6-7"), "Best"],
  excellent: ["circle", dot, "Excellent"],
  good: ["ring", dot, "Good"],
  book: ["page", line("M8 11h8M8 15.500h8"), "Book"],
  forced: ["square", line("M7 12h9M12.500 8l4 4-4 4"), "Forced"],
  inaccuracy: ["drop", text("?!", 14.6), "Inaccuracy"],
  mistake: ["drop", text("?", 14.6), "Mistake"],
  blunder: ["drop", text("??", 14.6), "Blunder"],
  miss: ["square", line("M8 8l8 8M16 8l-8 8"), "Miss"],
};

export const markIds = Object.keys(MARKS) as MarkId[];
export const markName = (id: MarkId) => MARKS[id][2];

export const Glyph = ({ id, transform }: { id: MarkId; transform?: string }) => (
  <g className={`glyph m-${id}`} transform={transform}>
    {SHAPES[MARKS[id][0]]}
    {MARKS[id][1]}
  </g>
);

/** @param named false where the grade's name is already written beside it */
export const Mark = ({ id, named = true }: { id: MarkId; named?: boolean }) => (
  <svg className="gm" viewBox="0 0 24 24" {...(named ? { role: "img", "aria-label": markName(id) } : { "aria-hidden": true })}>
    <Glyph id={id} />
  </svg>
);

/** Three boards in a stack, for the position that comes up three times. */
export const LogoMark = () => (
  <svg viewBox="0 0 28 28" aria-hidden="true">
    <g className="stack" strokeWidth="2" strokeLinejoin="round">
      <path className="s3" d="M11 9h14v17H11z" />
      <path className="s2" d="M7 5.500h14v17H7z" />
      <path className="s1" d="M3 2h14v17H3z" />
    </g>
  </svg>
);
export const Logo = () => <div className="logo"><LogoMark />Threefold</div>;

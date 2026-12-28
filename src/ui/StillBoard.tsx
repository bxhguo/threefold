import type { Color } from "chess.js";
import { Glyph, type MarkId, Piece } from "./art.tsx";

/** Set by each design in look.css. */
export const SQUARES = { light: "var(--sq-light)", dark: "var(--sq-dark)", lightMoved: "var(--sq-light-moved)", darkMoved: "var(--sq-dark-moved)", picked: "var(--sq-picked)" };

export const isLight = (square: string) => (square.charCodeAt(0) + Number(square[1])) % 2 === 1;
const DARK = Array.from({ length: 64 }, (_, i) => [i % 8, i >> 3] as const).filter(([x, y]) => (x + y) % 2);

interface Props {
  fen: string;
  bottom: Color;
  /** The move that led here, or is about to be judged, in UCI notation. */
  played: string;
  better?: string;
  /** Sits on the square the played move went to. */
  mark?: MarkId;
}

/** A still picture of a position, seen from one side, with the move played marked and a better one drawn as an arrow. */
export function StillBoard({ fen, bottom, played, better, mark }: Props) {
  const turn = ([x, y]: readonly [number, number]): [number, number] => (bottom === "w" ? [x, y] : [7 - x, 7 - y]);
  const at = (square: string) => turn([square.charCodeAt(0) - 97, 8 - Number(square[1])]);
  const pieces = fen.split(" ")[0]!.split("/").flatMap((row, y) => {
    let x = 0;
    return [...row].flatMap((char) => {
      if (/\d/.test(char)) return (x += Number(char)), [];
      return [{ code: (char === char.toUpperCase() ? "w" : "b") + char.toUpperCase(), at: turn([x++, y]) }];
    });
  });
  return (
    <svg className="still" viewBox="0 0 800 800" aria-hidden="true">
      <path fill={SQUARES.light} d="M0 0h800v800H0z" />
      <path fill={SQUARES.dark} d={DARK.map(([x, y]) => `M${x * 100} ${y * 100}h100v100h-100z`).join("")} />
      {[played.slice(0, 2), played.slice(2, 4)].map((square) => (
        <rect key={square} x={at(square)[0] * 100} y={at(square)[1] * 100} width="100" height="100" fill={isLight(square) ? SQUARES.lightMoved : SQUARES.darkMoved} />
      ))}
      {pieces.map(({ code, at: [x, y] }) => (
        <svg key={`${x}${y}`} x={x * 100} y={y * 100} width="100" height="100"><Piece code={code} /></svg>
      ))}
      {mark && <Badge at={at(played.slice(2, 4))} mark={mark} />}
      {better && <Arrow from={at(better.slice(0, 2))} to={at(better.slice(2, 4))} />}
    </svg>
  );
}

/** A move's mark on the corner of its square, on an 800 x 800 board. */
export const Badge = ({ at: [x, y], mark }: { at: [number, number]; mark: MarkId }) => (
  <g transform={`translate(${Math.min(x * 100 + 81, 776)} ${Math.max(y * 100 + 19, 24)})`}>
    <circle className="halo" r="24" />
    <Glyph id={mark} transform="scale(1.75) translate(-12 -12)" />
  </g>
);

/** The better move. Its pale edge keeps it clear of the dark squares and the black pieces. */
export function Arrow({ from, to }: { from: [number, number]; to: [number, number] }) {
  const [x1, y1, x2, y2] = [...from, ...to].map((v) => v * 100 + 50) as [number, number, number, number];
  const length = Math.hypot(x2 - x1, y2 - y1);
  const [ux, uy] = [(x2 - x1) / length, (y2 - y1) / length];
  const [hx, hy] = [x2 - ux * 44, y2 - uy * 44];
  const shaft = `M${x1 + ux * 22} ${y1 + uy * 22}L${hx} ${hy}`;
  const head = `M${x2 + ux * 4} ${y2 + uy * 4}L${hx - uy * 25} ${hy + ux * 25}L${hx + uy * 25} ${hy - ux * 25}z`;
  const layer = (colour: string, extra: number) => (
    <g fill={colour} stroke={colour}>
      <path d={shaft} strokeWidth={17 + extra} strokeLinecap="round" />
      <path d={head} strokeWidth={4 + extra} strokeLinejoin="round" />
    </g>
  );
  return <g opacity="0.92">{layer("var(--arrow-edge)", 7)}{layer("var(--arrow)", 0)}</g>;
}

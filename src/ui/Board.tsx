import type { Color } from "chess.js";
import { Chessboard, type ChessboardOptions } from "react-chessboard";
import { boardPieces, Glyph, type MarkId } from "./art.tsx";

const NOTATION = { fontSize: "clamp(9px, 1.2vw, 11px)", fontWeight: 600, lineHeight: 1 } as const;

const LOOK: ChessboardOptions = {
  id: "review",
  pieces: boardPieces,
  allowDragging: false,
  allowDrawingArrows: false,
  animationDurationInMs: 140,
  lightSquareStyle: { backgroundColor: "#e8eaf3" },
  darkSquareStyle: { backgroundColor: "#a6afd0" },
  lightSquareNotationStyle: { color: "#565c84" },
  darkSquareNotationStyle: { color: "#2f3567" },
  alphaNotationStyle: { ...NOTATION, position: "absolute", right: 3, bottom: 2 },
  numericNotationStyle: { ...NOTATION, position: "absolute", left: 3, top: 3 },
};

const isLight = (square: string) => (square.charCodeAt(0) + Number(square[1])) % 2 === 1;

interface BoardProps {
  fen: string;
  bottom: Color;
  /** The move that led here, in UCI notation. */
  last?: string;
  mark?: MarkId;
  /** The better move, drawn as an arrow. */
  better?: string;
}

export function Board({ fen, bottom, last, mark, better }: BoardProps) {
  /** Column and row from the top left, as the board is turned now. */
  const at = (square: string): [number, number] => {
    const x = square.charCodeAt(0) - 97;
    const y = 8 - Number(square[1]);
    return bottom === "w" ? [x, y] : [7 - x, 7 - y];
  };
  const [from, to] = [last?.slice(0, 2), last?.slice(2, 4)];
  const squareStyles = Object.fromEntries(
    [from, to].filter((s) => s !== undefined).map((s) => [s, { backgroundColor: isLight(s) ? "#ffe992" : "#ecca5c" }]),
  );
  const badge = to && mark ? at(to) : null;

  return (
    <div className="board">
      <Chessboard options={{ ...LOOK, position: fen, boardOrientation: bottom === "w" ? "white" : "black", squareStyles }} />
      <svg className="overlay" viewBox="0 0 800 800" aria-hidden="true">
        {badge && mark && (
          <g transform={`translate(${Math.min(badge[0] * 100 + 81, 776)} ${Math.max(badge[1] * 100 + 19, 24)})`}>
            <circle className="halo" r="24" />
            <Glyph id={mark} transform="scale(1.75) translate(-12 -12)" />
          </g>
        )}
        {better && <Arrow from={at(better.slice(0, 2))} to={at(better.slice(2, 4))} />}
      </svg>
    </div>
  );
}

function Arrow({ from, to }: { from: [number, number]; to: [number, number] }) {
  const [x1, y1, x2, y2] = [...from, ...to].map((v) => v * 100 + 50) as [number, number, number, number];
  const length = Math.hypot(x2 - x1, y2 - y1);
  const [ux, uy] = [(x2 - x1) / length, (y2 - y1) / length];
  const [hx, hy] = [x2 - ux * 44, y2 - uy * 44];
  return (
    <g fill="#2b8a57" stroke="#2b8a57" opacity="0.88">
      <path d={`M${x1 + ux * 22} ${y1 + uy * 22}L${hx} ${hy}`} strokeWidth="17" strokeLinecap="round" />
      <path
        d={`M${x2 + ux * 4} ${y2 + uy * 4}L${hx - uy * 25} ${hy + ux * 25}L${hx + uy * 25} ${hy - ux * 25}z`}
        strokeWidth="4"
        strokeLinejoin="round"
      />
    </g>
  );
}

/** @param white White's win chance, or null while the engine hasn't got there yet */
export function EvalBar({ white, bottom }: { white: number | null; bottom: Color }) {
  const share = white ?? 50;
  const whiteAhead = share >= 50;
  return (
    <div className="bar" role="img" aria-label={white === null ? "Win chance not known yet" : `White's win chance ${Math.round(share)}%`}>
      <i style={{ height: `${share}%`, [bottom === "w" ? "bottom" : "top"]: 0 }} />
      {white !== null && (
        <span style={{ [(bottom === "w") === whiteAhead ? "bottom" : "top"]: 4, color: whiteAhead ? "#1f2350" : "#fff" }}>
          {Math.round(whiteAhead ? share : 100 - share)}
        </span>
      )}
    </div>
  );
}

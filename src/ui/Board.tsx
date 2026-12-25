import { Chess, type Color } from "chess.js";
import { useMemo, useState } from "react";
import { Chessboard, type ChessboardOptions } from "react-chessboard";
import { uci } from "../analysis/game.ts";
import { boardPieces, Glyph, type MarkId, Piece } from "./art.tsx";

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
  /** Lets the side to move play, by dragging a piece or by choosing it and then a square. Gets the move in UCI notation. */
  play?: (move: string) => void;
}

export function Board({ fen, bottom, last, mark, better, play }: BoardProps) {
  const legal = useMemo(() => (play ? new Chess(fen).moves({ verbose: true }) : []), [fen, !play]);
  const [chosen, choose] = useState<string | null>(null);
  /** A pawn move to the last rank, waiting for a piece to be picked. */
  const [promoting, promote] = useState<{ from: string; to: string } | null>(null);
  const picked = play && legal.some((move) => move.from === chosen) ? chosen : null;
  const attempt = (start: string, end: string): boolean => {
    const moves = legal.filter((move) => move.from === start && move.to === end);
    if (!play || !moves.length) return false;
    choose(null);
    if (moves.length > 1) promote({ from: start, to: end });
    else play(uci(moves[0]!));
    return true;
  };
  const click = (square: string) => {
    if (promoting) return promote(null);
    if (picked && attempt(picked, square)) return;
    choose(square !== picked && legal.some((move) => move.from === square) ? square : null);
  };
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
  if (picked) squareStyles[picked] = { backgroundColor: "#8fd0b0" };
  const badge = to && mark ? at(to) : null;
  const targets = new Map(legal.filter((move) => move.from === picked).map((move) => [move.to, move.isCapture() || move.isEnPassant()]));

  return (
    <div className="board">
      <Chessboard
        options={{
          ...LOOK,
          position: fen,
          boardOrientation: bottom === "w" ? "white" : "black",
          squareStyles,
          ...(play && {
            allowDragging: !promoting,
            canDragPiece: ({ square }) => legal.some((move) => move.from === square),
            onPieceDrop: ({ sourceSquare, targetSquare }) => targetSquare !== null && attempt(sourceSquare, targetSquare),
            onSquareClick: ({ square }) => click(square),
          }),
        }}
      />
      <svg className="overlay" viewBox="0 0 800 800" aria-hidden="true">
        {[...targets].map(([square, capture]) => {
          const [x, y] = at(square);
          return <circle key={square} className={capture ? "target take" : "target"} cx={x * 100 + 50} cy={y * 100 + 50} r={capture ? 43 : 15} />;
        })}
        {badge && mark && (
          <g transform={`translate(${Math.min(badge[0] * 100 + 81, 776)} ${Math.max(badge[1] * 100 + 19, 24)})`}>
            <circle className="halo" r="24" />
            <Glyph id={mark} transform="scale(1.75) translate(-12 -12)" />
          </g>
        )}
        {better && <Arrow from={at(better.slice(0, 2))} to={at(better.slice(2, 4))} />}
      </svg>
      {promoting && play && (
        <div className="promote" role="group" aria-label="Promote to">
          {([["q", "Queen"], ["r", "Rook"], ["b", "Bishop"], ["n", "Knight"]] as const).map(([piece, name]) => (
            <button key={piece} aria-label={name} onClick={() => { promote(null); play(promoting.from + promoting.to + piece); }}>
              <Piece code={fen.split(" ")[1] + piece.toUpperCase()} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const DARK = Array.from({ length: 64 }, (_, i) => [i % 8, i >> 3] as const).filter(([x, y]) => (x + y) % 2);

/** A small still picture of a position, seen from one side, with the move played marked and a better one drawn as an arrow. */
export function StillBoard({ fen, bottom, played, better }: { fen: string; bottom: Color; played: string; better?: string }) {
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
      <path fill="#e8eaf3" d="M0 0h800v800H0z" />
      <path fill="#a6afd0" d={DARK.map(([x, y]) => `M${x * 100} ${y * 100}h100v100h-100z`).join("")} />
      {[played.slice(0, 2), played.slice(2, 4)].map((square) => (
        <rect key={square} x={at(square)[0] * 100} y={at(square)[1] * 100} width="100" height="100" fill={isLight(square) ? "#ffe992" : "#ecca5c"} />
      ))}
      {pieces.map(({ code, at: [x, y] }) => (
        <svg key={`${x}${y}`} x={x * 100} y={y * 100} width="100" height="100"><Piece code={code} /></svg>
      ))}
      {better && <Arrow from={at(better.slice(0, 2))} to={at(better.slice(2, 4))} />}
    </svg>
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

import { Chess, type Color } from "chess.js";
import { useMemo, useState } from "react";
import { Chessboard, type ChessboardOptions } from "react-chessboard";
import { uci } from "../analysis/game.ts";
import { boardPieces, type MarkId, Piece } from "./art.tsx";
import { Arrow, Badge, isLight, SQUARES } from "./StillBoard.tsx";

const NOTATION = { fontSize: "clamp(9px, 1.2vw, 11px)", fontWeight: 600, lineHeight: 1 } as const;

const LOOK: ChessboardOptions = {
  id: "review",
  pieces: boardPieces,
  allowDragging: false,
  allowDrawingArrows: false,
  animationDurationInMs: 140,
  lightSquareStyle: { backgroundColor: SQUARES.light },
  darkSquareStyle: { backgroundColor: SQUARES.dark },
  lightSquareNotationStyle: { color: "var(--sq-on-light)" },
  darkSquareNotationStyle: { color: "var(--sq-on-dark)" },
  alphaNotationStyle: { ...NOTATION, position: "absolute", right: 3, bottom: 2 },
  numericNotationStyle: { ...NOTATION, position: "absolute", left: 3, top: 3 },
};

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
    [from, to].filter((s) => s !== undefined).map((s) => [s, { backgroundColor: isLight(s) ? SQUARES.lightMoved : SQUARES.darkMoved }]),
  );
  if (picked) squareStyles[picked] = { backgroundColor: SQUARES.picked };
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
        {badge && mark && <Badge at={badge} mark={mark} />}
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

/** @param white White's win chance, or null while the engine hasn't got there yet */
export function EvalBar({ white, bottom }: { white: number | null; bottom: Color }) {
  const share = white ?? 50;
  const whiteAhead = share >= 50;
  return (
    <div className="bar" role="img" aria-label={white === null ? "Win chance not known yet" : `White's win chance ${Math.round(share)}%`}>
      <i style={{ transform: `scaleY(${share / 100})`, transformOrigin: bottom === "w" ? "bottom" : "top" }} />
      {white !== null && (
        <span className={whiteAhead ? "on-white" : "on-black"} style={{ [(bottom === "w") === whiteAhead ? "bottom" : "top"]: 4 }}>
          {Math.round(whiteAhead ? share : 100 - share)}
        </span>
      )}
    </div>
  );
}

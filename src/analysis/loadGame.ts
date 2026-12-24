import { type Game, parseGame } from "./game.ts";
import { readHeaders } from "./pgnFile.ts";

/** Reads one pasted game, or says in plain words why it can't be reviewed. */
export function loadGame(pgn: string): { game: Game } | { error: string } {
  const { Variant } = readHeaders(pgn);
  if (Variant && !["Standard", "From Position"].includes(Variant)) {
    return { error: `Threefold only reviews standard chess, and this game is ${Variant}.` };
  }
  if (!/^\s*\[\w+\s+"/m.test(pgn) && !/\d+\.\s*\S/.test(pgn)) {
    return { error: "That doesn't look like a PGN. Copy the whole thing, including the moves." };
  }
  try {
    const game = parseGame(pgn);
    return game.moves.length ? { game } : { error: "This PGN has no moves in it." };
  } catch (error) {
    const move = error instanceof Error && error.message.match(/Invalid move in PGN: (\S+)/)?.[1];
    return { error: move ? `This game has a move that can't be played: ${move}.` : "This PGN couldn't be read. Copy the whole thing and try again." };
  }
}

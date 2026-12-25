import { Chess } from "chess.js";
import { Engine } from "../../src/engine/engine.ts";

interface Script {
  /** Told about every search, with the moves played before it. */
  onSearch?: (moves: string[]) => void | Promise<void>;
  /** The score of the second line, when one is asked for. */
  second?: number;
}

/** An engine that answers at once with a level score, for tests about everything around the engine. */
export function startScriptedEngine(options: Script = {}): Promise<Engine> {
  let onLine = (_: string) => {};
  let onError = (_: Error) => {};
  let moves: string[] = [];
  let lines = 1;
  const answer = async (command: string) => {
    if (command === "uci") return onLine("uciok");
    if (command === "isready") return onLine("readyok");
    if (command.startsWith("setoption name MultiPV")) lines = Number(command.split(" ").pop());
    if (command.startsWith("position")) moves = command.split(" moves ")[1]?.split(" ") ?? [];
    if (!command.startsWith("go")) return;
    try {
      await options.onSearch?.(moves);
    } catch (error) {
      return onError(error as Error);
    }
    const chess = new Chess();
    for (const move of moves) chess.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
    const legal = chess.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ""));
    const reply = command.split(" searchmoves ")[1] ?? legal[0];
    onLine(`info depth 1 multipv 1 score cp 0 pv ${reply}`);
    if (lines > 1 && legal[1]) onLine(`info depth 1 multipv 2 score cp ${options.second ?? 0} pv ${legal[1]}`);
    onLine(`bestmove ${reply}`);
  };
  return Engine.start({
    send: (command) => void setTimeout(() => void answer(command)),
    onLine: (listener) => (onLine = listener),
    onError: (listener) => (onError = listener),
    close: () => {},
  });
}

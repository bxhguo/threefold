import { Chess } from "chess.js";
import { Engine } from "../../src/engine/engine.ts";

/** An engine that answers at once with a level score, for tests about everything around the engine. */
export function startScriptedEngine(options: { onSearch?: (moves: string[]) => void | Promise<void> } = {}): Promise<Engine> {
  let onLine = (_: string) => {};
  let onError = (_: Error) => {};
  let moves: string[] = [];
  const answer = async (command: string) => {
    if (command === "uci") return onLine("uciok");
    if (command === "isready") return onLine("readyok");
    if (command.startsWith("position")) moves = command.split(" moves ")[1]?.split(" ") ?? [];
    if (!command.startsWith("go")) return;
    try {
      await options.onSearch?.(moves);
    } catch (error) {
      return onError(error as Error);
    }
    const chess = new Chess();
    for (const move of moves) chess.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
    const reply = command.split(" searchmoves ")[1] ?? chess.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ""))[0];
    onLine(`info depth 1 multipv 1 score cp 0 pv ${reply}`);
    onLine(`bestmove ${reply}`);
  };
  return Engine.start({
    send: (command) => void setTimeout(() => void answer(command)),
    onLine: (listener) => (onLine = listener),
    onError: (listener) => (onError = listener),
    close: () => {},
  });
}

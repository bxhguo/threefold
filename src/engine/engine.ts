import { CP_LIMIT, ENGINE } from "../analysis/constants.ts";

/** Something that carries UCI text to and from an engine: a Web Worker, or a process in tests. */
export interface Transport {
  send(command: string): void;
  onLine(listener: (line: string) => void): void;
  onError(listener: (error: Error) => void): void;
  close(): void;
}

export interface Line {
  /** Centipawns for the side to move, clamped, with a forced mate at the limit. */
  cp: number;
  /** Moves to mate, negative when the side to move is being mated. */
  mate: number | null;
  /** The engine's expected moves, in UCI notation. */
  pv: string[];
}

export interface Position {
  /** Leave out for the normal starting position. */
  startFen?: string;
  /** Every move so far, so the engine can see draws by repetition. */
  moves: string[];
}

export interface SearchOptions {
  depth: number;
  multiPv?: number;
  /** Limits the search to these moves. */
  searchMoves?: string[];
  signal?: AbortSignal;
}

/** Reads one `info` line, or returns null when it has no score and line. */
export function parseInfo(text: string): { index: number; bound: boolean; line: Line } | null {
  if (!text.startsWith("info ")) return null;
  const score = text.match(/ score (cp|mate) (-?\d+)( lowerbound| upperbound)?/);
  const pv = text.match(/ pv (.+)$/);
  if (!score || !pv) return null;
  const value = Number(score[2]);
  const isMate = score[1] === "mate";
  const cp = isMate ? (value > 0 ? CP_LIMIT : -CP_LIMIT) : Math.min(CP_LIMIT, Math.max(-CP_LIMIT, value));
  return {
    index: Number(text.match(/ multipv (\d+)/)?.[1] ?? 1) - 1,
    bound: score[3] !== undefined,
    line: { cp, mate: isMate ? value : null, pv: pv[1]!.trim().split(/\s+/) },
  };
}

/** One engine, which runs one search at a time. */
export class Engine {
  private waiting: { onLine: (line: string) => void; reject: (error: Error) => void } | null = null;
  private failure: Error | null = null;
  private multiPv = 1;

  private readonly transport: Transport;

  private constructor(transport: Transport) {
    this.transport = transport;
    transport.onLine((line) => this.waiting?.onLine(line));
    transport.onError((error) => {
      this.failure = error;
      this.waiting?.reject(error);
    });
  }

  static async start(transport: Transport): Promise<Engine> {
    const engine = new Engine(transport);
    try {
      await engine.run(["uci"], (line) => line === "uciok");
      await engine.run([`setoption name Hash value ${ENGINE.hashMb}`, "isready"], (line) => line === "readyok");
      return engine;
    } catch (error) {
      engine.close();
      throw error;
    }
  }

  /** Clears what the engine remembers. Call between games, never between moves. */
  async newGame(): Promise<void> {
    await this.run(["ucinewgame", "isready"], (line) => line === "readyok");
  }

  /** Searches a position and returns its lines, best first. */
  async search(position: Position, options: SearchOptions): Promise<Line[]> {
    const { depth, multiPv = 1, searchMoves, signal } = options;
    signal?.throwIfAborted();
    const commands: string[] = [];
    if (multiPv !== this.multiPv) {
      commands.push(`setoption name MultiPV value ${multiPv}`);
      this.multiPv = multiPv;
    }
    const start = position.startFen ? `fen ${position.startFen}` : "startpos";
    commands.push(`position ${start}${position.moves.length ? ` moves ${position.moves.join(" ")}` : ""}`);
    commands.push(`go depth ${depth}${searchMoves ? ` searchmoves ${searchMoves.join(" ")}` : ""}`);

    const exact: Line[] = [];
    const bounds: Line[] = [];
    const stop = () => this.transport.send("stop");
    signal?.addEventListener("abort", stop, { once: true });
    try {
      await this.run(commands, (text) => {
        const info = parseInfo(text);
        if (info) (info.bound ? bounds : exact)[info.index] = info.line;
        return text.startsWith("bestmove");
      });
    } finally {
      signal?.removeEventListener("abort", stop);
    }
    signal?.throwIfAborted();
    const lines = exact.length ? exact : bounds;
    if (!lines[0]) throw new Error(`The engine gave no line for: ${commands.at(-2)}`);
    return lines;
  }

  close(): void {
    this.waiting?.reject(new Error("The engine was closed"));
    this.failure = new Error("The engine was closed");
    this.transport.close();
  }

  private run(commands: string[], isDone: (line: string) => boolean): Promise<void> {
    if (this.failure) return Promise.reject(this.failure);
    if (this.waiting) return Promise.reject(new Error("The engine is already busy"));
    return new Promise<void>((resolve, reject) => {
      this.waiting = { onLine: (line) => isDone(line) && resolve(), reject };
      for (const command of commands) this.transport.send(command);
    }).finally(() => {
      this.waiting = null;
    });
  }
}

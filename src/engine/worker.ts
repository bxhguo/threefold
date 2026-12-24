import { ENGINE } from "../analysis/constants.ts";
import { Engine, type Transport } from "./engine.ts";

/** Starts Stockfish in a Web Worker, so searches never freeze the page. */
export function startEngine(): Promise<Engine> {
  const worker = new Worker(import.meta.env.BASE_URL + ENGINE.file);
  const transport: Transport = {
    send: (command) => worker.postMessage(command),
    onLine: (listener) => {
      worker.onmessage = (event: MessageEvent<unknown>) => {
        if (typeof event.data === "string") listener(event.data);
      };
    },
    onError: (listener) => {
      worker.onerror = (event) => listener(new Error(event.message || "The engine failed to load"));
    },
    close: () => worker.terminate(),
  };
  return Engine.start(transport);
}

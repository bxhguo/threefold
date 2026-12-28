import { ENGINE } from "../analysis/constants.ts";
import { Engine, type Transport } from "./engine.ts";

/** Where a worker can read the engine's .wasm without downloading it again. */
let wasm: Promise<string> | undefined;

/** The worker says nothing when its .wasm can't be downloaded, so the page downloads it and hands it over. */
async function download(url: string): Promise<string> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Status ${response.status}`);
    return URL.createObjectURL(await response.blob());
  } catch (cause) {
    wasm = undefined;
    throw new Error("The engine couldn't be downloaded. Check your connection.", { cause });
  }
}

/** Starts Stockfish in a Web Worker, so searches never freeze the page. */
export async function startEngine(): Promise<Engine> {
  const file = import.meta.env.BASE_URL + ENGINE.file;
  // The engine reads its .wasm from the address after the #.
  const worker = new Worker(`${file}#${encodeURIComponent(await (wasm ??= download(file.replace(/js$/, "wasm"))))}`);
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

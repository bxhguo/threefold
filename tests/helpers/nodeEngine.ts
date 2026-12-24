import { spawn } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { ENGINE } from "../../src/analysis/constants.ts";
import { Engine } from "../../src/engine/engine.ts";

/** Runs the same engine file the site ships, as a Node process. */
export function startNodeEngine(): Promise<Engine> {
  const child = spawn(process.execPath, [join(import.meta.dirname, "../../public", ENGINE.file)]);
  const lines = createInterface({ input: child.stdout });
  return Engine.start({
    send: (command) => child.stdin.write(command + "\n"),
    onLine: (listener) => lines.on("line", listener),
    onError: (listener) => {
      child.on("error", listener);
      child.on("exit", (code) => listener(new Error(`The engine stopped with code ${code}`)));
    },
    close: () => child.kill(),
  });
}

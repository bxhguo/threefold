import { analyzeGame } from "../src/analysis/analyze.ts";
import { DEPTH } from "../src/analysis/constants.ts";
import { parseGame } from "../src/analysis/game.ts";
import { startEngine } from "../src/engine/worker.ts";
import { GAMES } from "../tests/helpers/games.ts";

const out = document.querySelector("#out")!;
const button = document.querySelector<HTMLButtonElement>("#run")!;

button.addEventListener("click", async () => {
  button.disabled = true;
  out.textContent = "Starting the engine...\n";
  // The longest wait between timer ticks shows whether the page ever froze.
  let last = performance.now();
  let longestGap = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    longestGap = Math.max(longestGap, now - last);
    last = now;
  }, 10);
  try {
    const engine = await startEngine();
    const text: string[] = [];
    for (const name of ["opera", "repetition"] as const) {
      const started = performance.now();
      const review = await analyzeGame(parseGame(GAMES[name]), engine, {
        depth: DEPTH.quick,
        checkGreat: true,
        onProgress: (done, total) => (out.textContent = `${name}: ${done} of ${total}`),
      });
      const { white, black } = review.accuracy;
      text.push(
        `${name}: ${((performance.now() - started) / 1000).toFixed(1)} s, accuracy ${white?.toFixed(1)} / ${black?.toFixed(1)}`,
        ...review.moves
          .filter((m) => (m.label && m.label !== "book") || m.loss >= 10)
          .map((m) => `  ${Math.floor(m.ply / 2) + 1}${m.color === "w" ? "." : "..."}${m.san} ${m.grade} ${m.label ?? ""} loss ${m.loss.toFixed(1)}`),
        "",
      );
    }
    engine.close();
    out.textContent = `DONE from ${location.href}\nlongest page freeze ${longestGap.toFixed(0)} ms\n\n${text.join("\n")}`;
  } catch (error) {
    out.textContent = `FAIL\n${error}`;
  } finally {
    clearInterval(timer);
    button.disabled = false;
  }
});

// Turns the opening TSV files into src/analysis/book.json: every position along
// every line, not only the named end positions. Named positions carry their name.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Chess } from "chess.js";

const root = join(import.meta.dirname, "..");
const positions = {};
let lines = 0;
for (const volume of ["a", "b", "c", "d", "e"]) {
  const rows = readFileSync(join(root, "data/openings", `${volume}.tsv`), "utf8").trim().split("\n").slice(1);
  for (const row of rows) {
    const [, name, pgn] = row.split("\t");
    const chess = new Chess();
    for (const san of pgn.replace(/\d+\.\s*/g, "").trim().split(/\s+/)) {
      chess.move(san);
      positions[chess.fen().split(" ").slice(0, 4).join(" ")] ??= 0;
    }
    positions[chess.fen().split(" ").slice(0, 4).join(" ")] = name;
    lines++;
  }
}
const out = join(root, "src/analysis/book.json");
writeFileSync(out, JSON.stringify(positions));
const named = Object.values(positions).filter(Boolean).length;
console.log(`${lines} lines, ${Object.keys(positions).length} positions, ${named} named`);

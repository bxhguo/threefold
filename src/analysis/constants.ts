// Every tunable number lives here. Record any change in CLAUDE.md.

/** Lichess's published curve from centipawns to win chance. */
export const WIN_CHANCE_SLOPE = 0.00368208;
/** Engine scores are clamped to this many centipawns; a forced mate counts as this. */
export const CP_LIMIT = 1000;

export const ENGINE = {
  file: "stockfish-19-lite-single.js",
  version: "stockfish-19.0.2-lite-single",
  hashMb: 64,
};

export const DEPTH = {
  quick: 14,
  full: 18,
  /** The MultiPV 2 search that Great needs, whatever depth the game ran at. */
  secondBest: 14,
};

/** A move gets the first grade whose limit its loss is under; otherwise it is a Blunder. */
export const GRADE_LIMITS = [
  ["excellent", 2],
  ["good", 5],
  ["inaccuracy", 10],
  ["mistake", 20],
] as const;

export const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };

export const BOOK_MAX_LOSS = 10;

export const BRILLIANT = {
  maxLoss: 2,
  /** Smallest capture check that counts as a sacrifice. */
  minSacrifice: 1,
  /** Another legal move has to score this or less, so the sacrifice was a choice. */
  alternativeMaxSacrifice: 0,
  maxWinBefore: 90,
  minWinAfter: 40,
};

export const GREAT = {
  maxLoss: 2,
  maxWinBefore: 90,
  minGap: 15,
  /** Win chance bands: winning, even, losing. */
  winningFrom: 65,
  evenFrom: 35,
};

export const MISS = {
  opponentMinLoss: 10,
  minWinBefore: 60,
  minLoss: 10,
  maxWinAfter: 55,
};

/** When the review page explains a move, and which simple reasons it can give. */
export const REASONS = {
  /** Moves that lose this much show the better move. */
  minLoss: 5,
  /** A missed mate this short is worth pointing out even if the move played still wins. */
  shortMate: 3,
  /** Material a reason has to be about, in pawns. */
  minMaterial: 2,
};

/** Lichess's accuracy method. */
export const ACCURACY = {
  scale: 103.1668,
  decay: 0.04354,
  offset: -3.1669,
  bonus: 1,
  pliesPerWindowStep: 10,
  minWindow: 2,
  maxWindow: 8,
  minWeight: 0.5,
  maxWeight: 12,
  harmonicFloor: 1,
};

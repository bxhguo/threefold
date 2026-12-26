// Every tunable number lives here.

/** Lichess's published curve from centipawns to win chance. */
export const WIN_CHANCE_SLOPE = 0.00368208;
/** Engine scores are clamped to this many centipawns; a forced mate counts as this. */
export const CP_LIMIT = 1000;

export const ENGINE = {
  file: "stockfish-19-lite-single.js",
  version: "stockfish-19.0.2-lite-single",
  /** The code this exact build was made from. Its licence says anyone who gets the engine must be able to get this too. */
  source: "https://github.com/nmrugg/stockfish.js/tree/6ab3d63f7fe06d609b113f1caff2eac039542843",
  hashMb: 64,
};

export const DEPTH = {
  quick: 14,
  full: 18,
  /** The MultiPV 2 search that Great needs, whatever depth the game ran at. */
  secondBest: 14,
  /** Finding puzzles, which is a MultiPV 2 search too, and checking answers to them. */
  practice: 14,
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

/** Goes up when the label rules change. Reviews saved under older rules get their labels redone when they're opened. */
export const LABEL_RULES = 2;

/**
 * Chess.com's help page: a Great move turns losing into equal or equal into winning, or is the only good move.
 * It gives no numbers, so these were tuned to match its own reviews.
 */
export const GREAT = {
  /** Win chances from here up are winning, and from here up at least even. */
  winningFrom: 65,
  evenFrom: 35,
  /** Turning the game: how much better off the best reply leaves you than before the opponent's move. */
  minGain: 15,
  /** The only good move: every other one loses this much, which makes it a mistake. */
  minGap: 10,
  maxLoss: 2,
  maxWinBefore: 90,
};

export const MISS = {
  opponentMinLoss: 10,
  minWinBefore: 60,
  minLoss: 10,
  maxWinAfter: 55,
};

/** Explaining moves on the review page. Chess.com doesn't publish how it does this, so these are ours. */
export const REASONS = {
  /** Moves that lose this much get a sentence on what went wrong. */
  minLoss: 5,
  /** Material a hanging or attacked piece has to be worth, in pawns. */
  minMaterial: 2,
  /** How many half-moves of a line can win material. */
  lineLength: 5,
  /** A piece is more active when it gains this many squares. */
  moreSquares: 4,
  /** Two moves this close, in a position this many centipawns up or down, are both winning or both losing. */
  closeLoss: 5,
  decided: 500,
};

/** The patterns page. */
export const PATTERNS = {
  /** Averages only count positions where my win chance was in this range. Won and lost ones would hide weaknesses. */
  minWin: 10,
  maxWin: 90,
  /** The most knights, bishops, rooks and queens on the board, both sides together, in an endgame. */
  endgamePieces: 6,
  /** The last move that can count as the opening. */
  openingMoves: 12,
  /** Shares of the starting time: plenty is over the first, short is under the second. */
  plentyOfTime: 0.5,
  shortOfTime: 0.2,
  /** A winning position is this win chance or more on two of my moves in a row. */
  winning: 85,
  /** Mistake types: material that counts as won or left hanging, then a lone pawn, and how many half-moves the engine line gets to win it. */
  minMaterial: 2,
  pawn: 1,
  lineLength: 5,
  /** Findings from fewer games than this are hidden. */
  minGames: 10,
  leaks: 3,
  strengths: 2,
  /** A finding this many standard errors or more from my usual isn't likely to be chance. */
  clearFrom: 2,
};

/** The practice page. */
export const PRACTICE = {
  /** A mistake makes a puzzle when the best move beats the second best by this much win chance. */
  minGap: 10,
  /** An answer that loses less than this is right. */
  maxLoss: 2,
  /** Days until a puzzle comes back after each time it's solved. After the last one it retires. */
  days: [1, 3, 7],
};

/** Importing leaves out games that ended before White's fifth move. */
export const MIN_PLIES = 9;

/** Half-moves of each engine line that get saved. Patterns need 6, and the review page shows 5. */
export const SAVED_LINE = 10;

/**
 * Most engines for background reviews, which also never use more than half the CPU cores.
 * Measured on a 10-core Mac with other apps open: 3 were fastest, and 4 to 8 were no faster.
 */
export const MAX_ENGINES = 3;

/**
 * How fast game accuracy falls as the average loss per move grows: 100 * exp(-this * average loss).
 * Fitted to chess.com's scores for 24 games in step 4.
 */
export const ACCURACY_DECAY = 0.083;

/**
 * Chess.com is kinder to lower-rated players and says rating counts, but not how. This is fitted to its scores for
 * 24 games: the decay grows with this power of the rating, compared with `usual`. Ratings outside the fitted range count as its ends.
 */
export const ACCURACY_RATING = { usual: 320, power: 0.2, min: 100, max: 1250 };

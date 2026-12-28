import { Fragment, type ReactNode } from "react";
import { PATTERNS as P } from "../analysis/constants.ts";
import { type Kind, kindName } from "../analysis/pgnFile.ts";
import { type LibraryState, needsReview } from "../library/library.ts";
import type { MistakeGroup, MoveFact } from "../patterns/facts.ts";
import { enough, type Finding, type Group, type Patterns as Found } from "../patterns/patterns.ts";
import type { Pattern } from "../practice/queue.ts";
import { byKind, KindTabs } from "./MyGames.tsx";
import type { PositionList } from "./Positions.tsx";
import { usePatterns } from "./usePatterns.ts";
import { clockName, colour, count, groupName, mistakeName, openingName, patternName, phaseName } from "./words.ts";

const groupAbout: Record<MistakeGroup, string> = {
  allowed: "Your move let your opponent win something.",
  missed: "You could have won something, and your move didn't.",
  strategy: "Nothing was won or lost straight away, but your position got worse.",
};

const points = (n: number) => n.toFixed(1);

/** Where a finding happens, to finish "You lose 9.1 a move". */
function where(finding: Finding): string {
  if (finding.kind === "phase") return `in the ${finding.phase}`;
  if (finding.kind === "clock") return { plenty: "with over half your time left", some: "with 20 to 50% of your time left", short: "with under 20% of your time left" }[finding.clock];
  return `in the ${finding.group.family} as ${colour[finding.group.side]}`;
}
const patternOf = (finding: Finding): Pattern =>
  finding.kind === "phase" ? { by: "phase", phase: finding.phase }
  : finding.kind === "clock" ? { by: "clock", clock: finding.clock }
  : { by: "opening", side: finding.group.side, family: finding.group.family };

interface Props {
  state: LibraryState;
  kind: Kind | null;
  setKind: (kind: Kind) => void;
  /** Opens the moves behind a finding. */
  show: (list: PositionList) => void;
}

export function Patterns({ state, kind, setKind, show }: Props) {
  const { kinds, shown } = byKind(state.games, kind);
  const { patterns, done, total, unreadable } = usePatterns(shown?.games ?? [], shown?.id ?? "");
  if (!shown) return <main className="enter patterns" />;
  const name = kindName[shown.id].toLowerCase();
  const waiting = shown.games.filter(({ saved }) => needsReview(saved)).length;
  const openGroup = (pattern: Pattern, { moves, games, average }: Group) =>
    show({ title: patternName(pattern), pattern, moves, about: `${count(moves.length, "move")} from ${count(games, `${name} game`)}, losing ${points(average)} points of win chance a move on average.` });

  return (
    <main className="enter patterns">
      <h1>Patterns</h1>
      <div className="choose"><KindTabs kinds={kinds} shown={shown.id} setKind={setKind} /></div>
      {unreadable > 0 && <p className="problem">{count(unreadable, "game")} couldn't be read, so {unreadable === 1 ? "it isn't" : "they aren't"} counted here.</p>}
      {!patterns ? (
        <div className="box work"><div>
          <p>Reading your {name} games, {done} of {total}.</p>
          <progress max={total} value={done} aria-label="Games read" />
        </div></div>
      ) : !enough(patterns) ? (
        <p className="lead">
          Patterns need at least {P.minGames} reviewed games, and you have {patterns.games} in {name}.
          {waiting > 0 && ` ${count(waiting, "more")} ${waiting === 1 ? "is" : "are"} waiting for a review.`}
        </p>
      ) : (
        <Report patterns={patterns} name={name} waiting={waiting} show={show} openGroup={openGroup} />
      )}
    </main>
  );
}

interface ReportProps {
  patterns: Found;
  name: string;
  waiting: number;
  show: Props["show"];
  openGroup: (pattern: Pattern, group: Group) => void;
}

function Report({ patterns, name, waiting, show, openGroup }: ReportProps) {
  const { overall, phases, clocks, openings, leaks, strengths, winning, mistakes } = patterns;
  const usual = overall.average;
  const gamesPlayed = count(patterns.games, `${name} game`);
  const common = openings.filter(enough);
  const closest = openings[0];
  const openMoves = (pattern: Pattern, moves: MoveFact[], games: number) =>
    show({ title: patternName(pattern), pattern, moves, about: `${count(moves.length, "move")} from ${count(games, `${name} game`)}.` });

  return (
    <>
      <p className="lead">
        In {gamesPlayed} you lose <b>{points(usual)} points</b> of win chance a move on average. Everything here is compared with that.
        {waiting > 0 && ` ${count(waiting, "game")} still ${waiting === 1 ? "needs" : "need"} a review.`}
      </p>

      <div className="report">
        <Findings title="Biggest leaks" none="No part of your game costs you more than the rest." findings={leaks} usual={usual} open={openGroup} />
        <Findings title="Strengths" none="No part of your game is clearly better than the rest." findings={strengths} usual={usual} open={openGroup} />

        <Section title="Game phase" note="Win chance lost a move">
          <Bars usual={usual} rows={phases.map(({ phase, group }) => ({ pattern: { by: "phase", phase }, name: phaseName[phase], group }))} all={overall.moves.length} open={openGroup} />
        </Section>

        {clocks.some(({ group }) => group.moves.length) && (
          <Section title="Time on your clock" note="Win chance lost a move">
            <Bars usual={usual} rows={clocks.map(({ clock, group }) => ({ pattern: { by: "clock", clock }, name: clockName[clock], group }))} all={overall.moves.length} open={openGroup} />
          </Section>
        )}

        <Section full title="Openings" note={common.length ? "Win chance lost a move, over the whole game" : undefined}>
          {common.map((group) => (
            <button key={openingName(group)} className="line opening" onClick={() => openGroup({ by: "opening", side: group.side, family: group.family }, group)}>
              <span>
                <b>{openingName(group)}</b>
                <small>
                  {count(group.games, "game")}: {group.results.won} won, {group.results.drawn} drawn, {group.results.lost} lost.
                  {group.winAtMove12 !== null && ` Win chance at move ${P.openingMoves}: ${Math.round(group.winAtMove12)}%${group.gamesAtMove12 < group.games ? ` (${count(group.gamesAtMove12, "game")})` : ""}.`}
                </small>
              </span>
              <span className="wdl" aria-hidden="true">{[group.results.won, group.results.drawn, group.results.lost].map((games, i) => <i key={i} style={{ flexGrow: games }} />)}</span>
              <b className="value">{points(group.average)}</b>
            </button>
          ))}
          {openings.length > common.length && (
            <p>
              {common.length
                ? `${count(openings.length - common.length, "more opening")} with fewer than ${P.minGames} games.`
                : `You haven't played any opening ${P.minGames} times yet.${closest ? ` The closest is the ${openingName(closest)}, with ${count(closest.games, "game")}.` : ""}`}
            </p>
          )}
          {!openings.length && <p>None of these games start with a named opening.</p>}
        </Section>

        <Section full title="Winning positions">
          {!enough(winning) ? (
            <p>You've been winning in {count(winning.games, "game")} so far. This needs {P.minGames}.</p>
          ) : winning.slips.length ? (
            <button className="line" onClick={() => show({ title: patternName({ by: "slip" }), pattern: { by: "slip" }, moves: winning.slips, results: true, about: `You had a win chance of ${P.winning}% or more on two of your moves in a row, and didn't win. Each one shows the move that lost the most after that.` })}>
              <span>
                <b>You didn't win {winning.slips.length} of the {winning.games} games you were winning.</b>
                <small>You lost {winning.lost} and drew {winning.drawn}. Winning means {P.winning}% or more on two of your moves in a row.</small>
              </span>
              <b className="value">{Math.round((winning.slips.length / winning.games) * 100)}%</b>
            </button>
          ) : (
            <p>You won all {winning.games} games where you were winning.</p>
          )}
        </Section>

        <Section full title="Kinds of mistake" note="Moves">
          <Mistakes mistakes={mistakes} open={openMoves} />
        </Section>

        <details className="box">
          <summary>How these are worked out</summary>
          <p>Win chance runs from 0 to 100, and a move loses points when the engine sees something better. Only your own moves count. Book moves, forced moves and positions already won or lost (under {P.minWin}% or over {P.maxWin}%) are left out of the averages.</p>
          <p>The endgame starts when {P.endgamePieces} or fewer knights, bishops, rooks and queens are left. Before that, the opening lasts up to move {P.openingMoves}.</p>
          <p>The cost a game is how much more you lose a move than usual, times how many of those moves you play in a game. "Could be chance" means your games vary enough to explain it.</p>
          <p>Mistakes and blunders use the limits chess.com publishes: 10 and 20 points. It also sorts play into tactics and strategy, but not how, so Threefold looks for a checkmate, a piece or a pawn won or lost in the engine's next {P.lineLength} half-moves. The rest is strategy.</p>
          <p>Nothing from fewer than {P.minGames} games is shown.</p>
        </details>
      </div>
    </>
  );
}

/** @param full across the page, instead of beside another */
const Section = ({ title, note, full, children }: { title: string; note?: string; full?: boolean; children: ReactNode }) => (
  <section className={`list${full ? " full" : ""}`}>
    <h2>{title} {note && <small>{note}</small>}</h2>
    {children}
  </section>
);

function Findings({ title, none, findings, usual, open }: { title: string; none: string; findings: Finding[]; usual: number; open: ReportProps["openGroup"] }) {
  return (
    <Section title={title} note={findings.length ? "Points a game" : undefined}>
      {!findings.length && <p>{none}</p>}
      {findings.map((finding) => {
        const { group } = finding;
        const { average, cost, clear, games, moves } = group;
        const leak = cost > 0;
        return (
          <button key={where(finding)} className={`line${clear ? "" : " unsure"}`} onClick={() => open(patternOf(finding), group)}>
            <span>
              <b>You lose {leak ? "" : "only "}{points(average)} a move {where(finding)}, against your usual {points(usual)}.</b>
              <small>
                {leak ? "Costs" : "Saves"} you {points(Math.abs(cost))} points a game. {count(games, "game")}, {count(moves.length, "move")}.
                {!clear && <>{" "}<em>Could be chance.</em></>}
              </small>
            </span>
            <b className="value">{leak ? "−" : "+"}{points(Math.abs(cost))}</b>
          </button>
        );
      })}
    </Section>
  );
}

interface Row {
  pattern: Pattern;
  name: string;
  group: Group;
}

/** Bars from 0, with a line at my usual loss. Groups with too few games only say so. */
function Bars({ rows, usual, all, open }: { rows: Row[]; usual: number; all: number; open: ReportProps["openGroup"] }) {
  const shown = rows.filter(({ group }) => enough(group));
  const longest = Math.max(usual, ...shown.map(({ group }) => group.average)) || 1;
  const width = (value: number) => `${(value / longest) * 100}%`;
  return (
    <div className="bars">
      {shown.map(({ pattern, name, group }, i) => (
        <button key={name} onClick={() => open(pattern, group)}>
          <span className="name"><b>{name}</b><small>{count(group.games, "game")}, {Math.round((group.moves.length / all) * 100)}% of your moves</small></span>
          <span className="track">
            <i style={{ width: width(group.average) }} />
            <u style={{ left: width(usual) }}>{i === 0 && <span>Usual {points(usual)}</span>}</u>
          </span>
          <b className="value">{points(group.average)}</b>
        </button>
      ))}
      {rows.filter(({ group }) => !enough(group)).map(({ name, group }) => (
        <p key={name}>{name}: {group.games ? `only ${count(group.games, "game")} so far` : "none yet"}.</p>
      ))}
    </div>
  );
}

/** Tactics, then strategy, as chess.com's stats have them, with the kinds of tactic under each. */
function Mistakes({ mistakes, open }: { mistakes: Found["mistakes"]; open: (pattern: Pattern, moves: MoveFact[], games: number) => void }) {
  const most = (a: { moves: MoveFact[] }, b: { moves: MoveFact[] }) => b.moves.length - a.moves.length;
  const shown = [...mistakes.filter(({ group }) => group !== "strategy").sort(most), ...mistakes.filter(({ group }) => group === "strategy")];
  const total = mistakes.reduce((sum, { moves }) => sum + moves.length, 0);
  const longest = Math.max(...mistakes.map(({ moves }) => moves.length), 1);
  const bar = (moves: MoveFact[]) => <span className="track"><i style={{ width: `${(moves.length / longest) * 100}%` }} /></span>;
  return (
    <div className="bars">
      {shown.map(({ group, moves, games, types }) => {
        if (!enough({ games })) return <p key={group}>{groupName[group]}: {games ? `only ${count(games, "game")} so far` : "none yet"}.</p>;
        const kinds = types.length > 1 ? types : [];
        const few = kinds.filter((kind) => !enough(kind));
        return (
          <Fragment key={group}>
            <button onClick={() => open({ by: "group", group }, moves, games)}>
              <span className="name">
                <b>{groupName[group]}</b>
                <small>{count(games, "game")}, {Math.round((moves.length / total) * 100)}% of your mistakes. {groupAbout[group]}</small>
              </span>
              {bar(moves)}
              <b className="value">{moves.length}</b>
            </button>
            {kinds.filter(enough).sort(most).map(({ type, moves, games }) => (
              <button key={type} className="kind" onClick={() => open({ by: "mistake", mistake: type }, moves, games)}>
                <span className="name"><b>{mistakeName[type]}</b><small>{count(games, "game")}</small></span>
                {bar(moves)}
                <b className="value">{moves.length}</b>
              </button>
            ))}
            {few.length > 0 && <p className="kind">Fewer than {P.minGames} games: {few.map(({ type, games }) => `${mistakeName[type].toLowerCase()} (${games})`).join(", ")}.</p>}
          </Fragment>
        );
      })}
    </div>
  );
}

import { type FormEvent, useEffect, useRef, useState } from "react";
import { describeMonth } from "../analysis/pgnFile.ts";
import { monthsWithGames } from "../library/chessCom.ts";
import { library } from "../library/index.ts";

/** Months offered at first. More can be chosen, but reviewing them takes longer. */
const FIRST_CHOICE = 3;

/**
 * @param lookup a username to look up straight away
 * @param started called once the import is under way
 */
export function ImportGames({ usernames, lookup, started }: { usernames: string[]; lookup?: string; started: () => void }) {
  const [name, setName] = useState(lookup ?? usernames[0] ?? "");
  /** Newest first, for the name they were looked up with. */
  const [found, setFound] = useState<{ name: string; months: string[] } | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [looking, setLooking] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);

  const change = (next: string) => {
    setName(next);
    setFound(null);
    setMessage(null);
  };
  const look = async () => {
    const wanted = name.trim();
    if (!wanted) return setMessage({ text: "Type your chess.com username first.", bad: true });
    setLooking(true);
    setMessage(null);
    try {
      const months = await monthsWithGames(wanted, {
        onWait: (seconds, why) =>
          setMessage({ text: `${why === "busy" ? "Chess.com asked us to slow down" : "Chess.com can't be reached"}. Trying again in ${seconds} seconds.`, bad: false }),
      });
      setMessage(months.length ? null : { text: `${wanted} has no finished games on chess.com.`, bad: true });
      if (!months.length) return;
      setFound({ name: wanted, months });
      setTo(months[0]!);
      setFrom(months[Math.min(FIRST_CHOICE, months.length) - 1]!);
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : String(error), bad: true });
    } finally {
      setLooking(false);
    }
  };
  const asked = useRef(false);
  useEffect(() => {
    if (!lookup || asked.current) return;
    asked.current = true;
    void look();
  }, []);
  const [first, last] = from <= to ? [from, to] : [to, from];
  const chosen = found?.months.filter((month) => month >= first && month <= last) ?? [];
  const start = async (name: string) => {
    try {
      await library.startImport(name, chosen);
      started();
    } catch {
      setMessage({ text: "The import couldn't start, because this browser couldn't save it. It may be out of space.", bad: true });
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (looking) return;
    void (found ? start(found.name) : look());
  };

  const months = (label: string, value: string, set: (month: string) => void) => (
    <label>
      {label}
      <select value={value} onChange={(event) => set(event.target.value)}>
        {found!.months.map((month) => <option key={month} value={month}>{describeMonth(month)}</option>)}
      </select>
    </label>
  );
  return (
    <form className="box import" onSubmit={submit}>
      <label htmlFor="player">Import from chess.com</label>
      <div className="pair">
        <input
          id="player"
          value={name}
          onChange={(event) => change(event.target.value)}
          placeholder="Your chess.com username"
          list="players"
          disabled={looking}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
        />
        <datalist id="players">{usernames.map((known) => <option key={known} value={known} />)}</datalist>
        {!found && <button className="btn main" disabled={looking}>{looking ? "Looking" : "Find my games"}</button>}
      </div>
      {message && <p className={message.bad ? "problem" : "note"} role="status">{message.text}</p>}
      {found && (
        <>
          <div className="range">
            {months("From", from, setFrom)}
            {months("To", to, setTo)}
          </div>
          <div className="row">
            <button className="btn main">Import {chosen.length === 1 ? "1 month" : `${chosen.length} months`}</button>
            <small>{found.months.length === 1 ? "That's the only month you've played in." : `You've played in ${found.months.length} different months.`}</small>
          </div>
        </>
      )}
    </form>
  );
}

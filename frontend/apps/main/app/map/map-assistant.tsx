"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { epeScopedQuery, insideEpeDivision } from "../../lib/epe-area";
import styles from "./map-assistant.module.css";

type CoordinateSource = "verified" | "openstreetmap";
type Place = { name: string; query: string; latitude?: number; longitude?: number; pinSource?: CoordinateSource };
type Option = { mode: string; cost: string; time: string; note: string };
type Turn = { role: "user" | "assistant"; text: string; places?: Place[]; options?: Option[]; offTopic?: boolean };

const HISTORY_KEY = "epelawa_map_history";
const HISTORY_TTL = 10 * 24 * 60 * 60 * 1000;
const HISTORY_MAX = 30;
type HistoryEntry = { id: string; at: number; turns: Turn[] };

/** Conversations wipe themselves after 10 days: every read and write drops expired ones first. */
function loadHistory(): HistoryEntry[] {
  let entries: HistoryEntry[] = [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return [];
    const floor = Date.now() - HISTORY_TTL;
    entries = parsed.flatMap((entry) => {
      const record = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : null;
      const id = typeof record?.id === "string" ? record.id : "";
      const at = Number(record?.at);
      const turns = Array.isArray(record?.turns) ? (record.turns as Turn[]) : [];
      return id && Number.isFinite(at) && at > floor && turns.length ? [{ id, at, turns }] : [];
    });
    if (entries.length < parsed.length) {
      try { window.localStorage.setItem(HISTORY_KEY, JSON.stringify(entries)); } catch {}
    }
  } catch {
    return [];
  }
  return entries;
}

function saveHistoryTurn(id: string, turns: Turn[]) {
  if (!id || !turns.length) return;
  try {
    const floor = Date.now() - HISTORY_TTL;
    const rest = loadHistory().filter((entry) => entry.id !== id);
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify([{ id, at: Date.now(), turns }, ...rest].slice(0, HISTORY_MAX)));
    const stale = window.localStorage.getItem(HISTORY_KEY);
    if (stale) {
      const kept = (JSON.parse(stale) as HistoryEntry[]).filter((entry) => entry.at > floor);
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(kept));
    }
  } catch {}
}

function coordinate(place: Place): string | null {
  const { latitude, longitude } = place;
  return typeof latitude === "number" && typeof longitude === "number" && insideEpeDivision(latitude, longitude)
    ? `${latitude.toFixed(6)},${longitude.toFixed(6)}`
    : null;
}

function directionsHref(place: Place) {
  const url = new URL("https://www.google.com/maps/dir/");
  url.searchParams.set("api", "1");
  url.searchParams.set("destination", coordinate(place) ?? epeScopedQuery(place.query));
  return url.toString();
}

/** A Google Maps frame pinpointing the place; no Maps API key is used or required for this embed. */
function googleEmbedHref(place: Place) {
  const url = new URL("https://www.google.com/maps");
  url.searchParams.set("q", coordinate(place) ?? epeScopedQuery(place.query));
  url.searchParams.set("z", "15");
  url.searchParams.set("output", "embed");
  return url.toString();
}

function pinStatusLabel(place: Place) {
  return place.pinSource === "verified"
    ? "Human-verified EPE LAWA location"
    : place.pinSource === "openstreetmap"
      ? "Search pin · not staff-verified"
      : "No verified pin · showing an unverified Google Maps search";
}

function BrainWaveMark() {
  return <span className={styles.orbGlow} aria-hidden="true">
    <svg className={styles.brainWave} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path className={styles.brainOutline} d="M32 8c-4.1-4.7-12.2-2.9-14.1 3.1-6.2-.3-10.4 6.6-7.6 12.2-5.3 4.6-3.8 12.8 2.6 15.2-.8 6.4 5.4 11.4 11.4 9.3C27 53.3 30 56 32 56s5-2.7 7.7-8.2c6 2.1 12.2-2.9 11.4-9.3 6.4-2.4 7.9-10.6 2.6-15.2 2.8-5.6-1.4-12.5-7.6-12.2C44.2 5.1 36.1 3.3 32 8Z" />
      <path className={styles.brainDivider} d="M32 9v44" />
      <path className={styles.waveTrace} d="M12 31h8l4-9 7 21 7-26 7 28 4-14h5" />
    </svg>
  </span>;
}

function MicIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>;
}

export default function MapAssistant() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const conversationId = useRef("");
  const inputId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLOListElement>(null);
  const historyButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    conversationId.current = `map-${Date.now()}`;
    setHistory(loadHistory());
  }, []);

  function openHistory() {
    setHistory(loadHistory());
    setHistoryOpen(true);
  }

  function closeHistory() {
    setHistoryOpen(false);
    historyButtonRef.current?.focus();
  }

  useEffect(() => {
    if (!historyOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeHistory(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [historyOpen]);

  function reopen(entry: HistoryEntry) {
    if (busy) return;
    setTurns(entry.turns);
    conversationId.current = entry.id;
    closeHistory();
    setError("");
    setNotice("");
  }

  useEffect(() => {
    const log = logRef.current;
    if (log && turns.length) log.scrollTop = log.scrollHeight;
  }, [turns, busy, error, notice]);

  async function ask(question: string) {
    const clean = question.replace(/\s+/g, " ").trim().slice(0, 500);
    if (!clean || busy) return;
    const next: Turn[] = [...turns, { role: "user", text: clean }];
    setTurns(next);
    setText("");
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const response = await fetch("/api/map/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ turns: next.slice(-8).map(({ role, text: body }) => ({ role, text: body })) }),
      });
      const data = (await response.json().catch(() => null)) as { reply?: { answer: string; options?: Option[]; places: Place[]; offTopic?: boolean }; error?: string } | null;
      if (!response.ok || !data?.reply) { setError(data?.error ?? "The assistant could not answer just now. Please try again."); return; }
      const done: Turn[] = [...next, { role: "assistant", text: data.reply.answer, places: data.reply.places, options: data.reply.options, offTopic: data.reply.offTopic }];
      setTurns(done);
      saveHistoryTurn(conversationId.current, done);
      setHistory(loadHistory());
    } catch {
      setError("You seem to be offline. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void ask(text);
  }

  function useVoice() {
    setNotice("Voice input is not available yet. Please type your question instead.");
    inputRef.current?.focus();
  }

  const empty = !turns.length && !busy && !error;

  return <section className={`${styles.root} page-full-bleed`} data-empty={empty ? "true" : "false"} aria-labelledby="map-assistant-title">
    <div className={styles.topbar}>
      <p className={styles.topbarTitle}>EPE LAWA directions assistant</p>
      <button type="button" ref={historyButtonRef} className={styles.historyButton} onClick={openHistory} aria-expanded={historyOpen}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
        <span>History</span>
      </button>
    </div>
    {historyOpen ? <div className={styles.historyPanel} role="dialog" aria-label="Assistant history">
      <div className={styles.historyHead}>
        <h2>History</h2>
        <button type="button" className={styles.historyClose} onClick={closeHistory} aria-label="Close history">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </button>
      </div>
      {history.length ? <ul className={styles.historyList}>
        {history.map((entry) => {
          const first = entry.turns.find((turn) => turn.role === "user")?.text ?? "Conversation";
          return <li key={entry.id}>
            <button type="button" className={styles.historyItem} onClick={() => reopen(entry)}>
              <strong>{first}</strong>
              <span>{new Date(entry.at).toLocaleString()}</span>
            </button>
          </li>;
        })}
      </ul> : <p className={styles.historyEmpty}>No saved conversations yet. Chats are kept on this device only and wipe themselves after 10 days.</p>}
    </div> : null}
    <ol ref={logRef} className={styles.log} tabIndex={0} aria-label="Map assistant conversation" aria-live="polite" aria-relevant="additions text">
      <li className={styles.greeting}>
        <BrainWaveMark />
        <p className={styles.hello}>Hello.</p>
        <h1 id="map-assistant-title" className={styles.question}>How can I help you today?</h1>
        <p className={styles.sub}>Ask me about routes, streets and places across Epe Division. When I know a destination, its Google Maps pin opens right below my reply.</p>
      </li>
      {turns.map((turn, index) => <li key={index} className={`${styles.message} ${turn.role === "user" ? styles.me : styles.bot}`}>
        <span className={styles.speaker}>{turn.role === "user" ? "YOU" : "EPE LAWA ASSISTANT"}</span>
        <p>{turn.text}</p>
        {turn.role === "assistant" && !turn.offTopic && turn.options?.length ? <div className={styles.optionsTableWrap} tabIndex={0} role="group" aria-label="Ways to travel, side by side">
          <table className={styles.optionsTable}>
            <caption>Ways to travel · costs are estimates</caption>
            <thead><tr><th scope="col">Option</th><th scope="col">Cost</th><th scope="col">Time</th><th scope="col">Good to know</th></tr></thead>
            <tbody>
              {turn.options.map((option) => <tr key={`${option.mode}-${option.cost}`}>
                <td>{option.mode}</td><td>{option.cost}</td><td>{option.time}</td><td>{option.note}</td>
              </tr>)}
            </tbody>
          </table>
        </div> : null}
        {turn.role === "assistant" && !turn.offTopic && turn.places?.length ? <div className={styles.destinations}>
          {turn.places.map((place) => {
            const point = coordinate(place);
            return <div key={`${place.name}-${place.query}`} className={styles.destination}>
              <div className={styles.destinationHeading}>
                <span className={styles.pinIcon} aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg></span>
                <div><strong>{place.name}</strong><span className={styles.pinStatus}>{pinStatusLabel(place)}</span></div>
              </div>
              <div className={styles.mapFrameWrap}>
                <iframe title={`Google Maps preview for ${place.name}`} src={googleEmbedHref(place)} loading="lazy" referrerPolicy="no-referrer-when-downgrade" sandbox="allow-same-origin allow-scripts allow-popups allow-forms" />
              </div>
              <a className={styles.directionsLink} href={directionsHref(place)} target="_blank" rel="noopener noreferrer">
                <span>{point ? "Open pinned directions in Google Maps" : "Search this destination in Google Maps"}</span>
                <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17 17 7M7 7h10v10"/></svg>
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </div>;
          })}
        </div> : null}
      </li>)}
      {busy ? <li className={`${styles.message} ${styles.bot} ${styles.thinking}`} role="status"><span className="sr-only">The assistant is thinking…</span><i /><i /><i /></li> : null}
    </ol>

    <div className={styles.composer}>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {notice ? <p className={styles.notice} role="status">{notice}</p> : null}
      <form className={styles.form} onSubmit={submit}>
        <label htmlFor={inputId} className="sr-only">Ask about directions or a place in Epe Division</label>
        <textarea id={inputId} ref={inputRef} rows={1} value={text} maxLength={500} placeholder="Ask anything…" onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void ask(text); } }} />
        <button type="button" className={styles.mic} onClick={useVoice} aria-label="Voice input is not available yet; use typing instead">
          <MicIcon />
        </button>
        <button type="submit" className={styles.send} disabled={busy || !text.trim()} aria-label="Ask the assistant">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>
        </button>
      </form>
      <div className={styles.footnote}>
        <span>AI can be wrong. Confirm routes and travel conditions locally.</span>
        <a href="/map/contribute">Teach the assistant or correct the map</a>
      </div>
    </div>
  </section>;
}

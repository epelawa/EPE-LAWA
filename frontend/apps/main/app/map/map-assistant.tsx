"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { epeScopedQuery, insideEpeDivision } from "../../lib/epe-area";
import styles from "./map-assistant.module.css";

type CoordinateSource = "verified" | "openstreetmap";
type Place = { name: string; query: string; latitude?: number; longitude?: number; pinSource?: CoordinateSource };
type Option = { mode: string; cost: string; time: string; note: string };
type Turn = { role: "user" | "assistant"; text: string; places?: Place[]; options?: Option[]; offTopic?: boolean; grounded?: boolean; typing?: boolean };
type DeviceOrigin = { latitude: number; longitude: number };
type OriginState = "idle" | "prompting" | "granted" | "denied" | "unavailable";
type RecognitionEvent = { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript?: string }>> };
type RecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function speechRecognition(): RecognitionLike | null {
  const scope = window as unknown as Record<string, unknown>;
  const Ctor = (scope.SpeechRecognition ?? scope.webkitSpeechRecognition) as (new () => RecognitionLike) | undefined;
  return Ctor ? new Ctor() : null;
}

const HISTORY_KEY = "epelawa_map_history";
const LOW_DATA_KEY = "epelawa_map_lowdata";
const STARTERS = [
  "How do I get to Oluwo Market in Epe?",
  "Bike or cab from Ajah to Epe — which is better?",
  "Where is Epe Fish Market and when is it open?",
  "Best route from Lekki to Epe town",
];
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

function directionsHref(place: Place, origin: DeviceOrigin | null) {
  const url = new URL("https://www.google.com/maps/dir/");
  url.searchParams.set("api", "1");
  if (origin) url.searchParams.set("origin", `${origin.latitude.toFixed(6)},${origin.longitude.toFixed(6)}`);
  url.searchParams.set("destination", coordinate(place) ?? epeScopedQuery(place.query));
  return url.toString();
}

function googleMapHref(place: Place) {
  const url = new URL("https://www.google.com/maps");
  url.searchParams.set("q", coordinate(place) ?? epeScopedQuery(place.query));
  url.searchParams.set("z", "15");
  return url.toString();
}

const EARTH_RADIUS_KM = 6371;

function distanceKm(from: DeviceOrigin, to: DeviceOrigin): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const midLat = Math.sin(toRad(to.latitude - from.latitude) / 2) ** 2
    + Math.cos(toRad(from.latitude)) * Math.cos(toRad(to.latitude)) * Math.sin(toRad(to.longitude - from.longitude) / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(midLat)));
}

function nearestPlaceIndex(places: Place[], origin: DeviceOrigin): number {
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  places.forEach((place, index) => {
    if (coordinate(place) === null || typeof place.latitude !== "number" || typeof place.longitude !== "number") return;
    const distance = distanceKm(origin, { latitude: place.latitude, longitude: place.longitude });
    if (distance < bestDistance) { bestDistance = distance; best = index; }
  });
  return best;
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
  const [origin, setOrigin] = useState<DeviceOrigin | null>(null);
  const [originState, setOriginState] = useState<OriginState>("idle");
  const [lowData, setLowData] = useState(false);
  const [speakingIndex, setSpeakingIndex] = useState<number | null>(null);
  const [listening, setListening] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const conversationId = useRef("");
  const inputId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLOListElement>(null);
  const historyButtonRef = useRef<HTMLButtonElement>(null);
  const lastQuestionRef = useRef("");
  const voiceRef = useRef<RecognitionLike | null>(null);
  const revealTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const pendingReply = useRef<{ base: Turn[]; full: Turn } | null>(null);

  useEffect(() => () => {
    try { voiceRef.current?.stop(); } catch {}
    if (revealTimer.current) clearInterval(revealTimer.current);
  }, []);

  useEffect(() => {
    conversationId.current = `map-${Date.now()}`;
    setHistory(loadHistory());
    try { setLowData(window.localStorage.getItem(LOW_DATA_KEY) === "1"); } catch {}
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

  function clearHistory() {
    try { window.localStorage.removeItem(HISTORY_KEY); } catch {}
    setHistory([]);
    setNotice("Saved conversations wiped from this device.");
  }

  function toggleLowData() {
    setLowData((current) => {
      const next = !current;
      try { window.localStorage.setItem(LOW_DATA_KEY, next ? "1" : "0"); } catch {}
      return next;
    });
  }

  function requestOrigin() {
    if (originState === "prompting") return;
    if (!("geolocation" in navigator)) { setOriginState("unavailable"); return; }
    setOriginState("prompting");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setOrigin({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        setOriginState("granted");
      },
      (error) => { setOriginState(error.code === error.PERMISSION_DENIED ? "denied" : "unavailable"); },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  }

  function originLabel() {
    if (originState === "prompting") return "Finding you\u2026";
    if (originState === "granted" && origin) return insideEpeDivision(origin.latitude, origin.longitude) ? "From your location" : "Outside Epe \u00b7 still routing";
    if (originState === "denied") return "Location blocked";
    if (originState === "unavailable") return "Location unavailable";
    return "Use my location";
  }

  async function shareAnswer(turn: Turn) {
    if (typeof navigator.share === "function") {
      try { await navigator.share({ title: "EPE LAWA directions", text: turn.text }); return; } catch { return; }
    }
    await copyAnswer(turn);
  }

  async function copyAnswer(turn: Turn) {
    try {
      await navigator.clipboard.writeText(turn.text);
      setNotice("Answer copied to your clipboard.");
    } catch {
      setNotice("Copying is blocked in this browser. Long-press the answer to copy it.");
    }
  }

  function listenAnswer(turn: Turn, index: number) {
    const speech = window.speechSynthesis;
    if (!speech) { setNotice("Spoken answers are not available in this browser."); return; }
    if (speech.speaking) { speech.cancel(); setSpeakingIndex(null); return; }
    speech.cancel();
    const utterance = new SpeechSynthesisUtterance(turn.text);
    utterance.onend = () => setSpeakingIndex((current) => (current === index ? null : current));
    utterance.onerror = () => setSpeakingIndex(null);
    setSpeakingIndex(index);
    speech.speak(utterance);
  }

  function recentPlaces(): Place[] {
    const seen = new Set<string>();
    const found: Place[] = [];
    for (const entry of history) {
      for (const turn of entry.turns) {
        if (turn.role !== "assistant") continue;
        for (const place of turn.places ?? []) {
          const key = (place.name || place.query).toLowerCase();
          if (!key || seen.has(key)) continue;
          seen.add(key);
          found.push(place);
          if (found.length >= 4) return found;
        }
      }
    }
    return found;
  }

  function reopen(entry: HistoryEntry) {
    if (busy) return;
    setTurns(entry.turns);
    conversationId.current = entry.id;
    closeHistory();
    setError("");
    setNotice("");
  }

  function commitTurn(base: Turn[], full: Turn) {
    const done = [...base.slice(0, -1), full];
    setTurns(done);
    saveHistoryTurn(conversationId.current, done);
    setHistory(loadHistory());
  }

  function finishReveal() {
    if (revealTimer.current) { clearInterval(revealTimer.current); revealTimer.current = null; }
    const pending = pendingReply.current;
    pendingReply.current = null;
    setRevealing(false);
    if (pending) commitTurn(pending.base, pending.full);
  }

  function revealAnswer(base: Turn[], full: Turn) {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { commitTurn(base, full); return; }
    const words = full.text.split(/(\s+)/);
    let shown = 0;
    pendingReply.current = { base, full };
    setRevealing(true);
    revealTimer.current = setInterval(() => {
      shown += 2;
      if (shown >= words.length) { finishReveal(); return; }
      const partial = words.slice(0, shown).join("");
      setTurns((current) => {
        const last = current.at(-1);
        if (last?.role !== "assistant" || !last.typing) return current;
        return [...current.slice(0, -1), { ...last, text: partial }];
      });
    }, 30);
  }

  async function ask(question: string, base: Turn[] = turns) {
    const clean = question.replace(/\s+/g, " ").trim().slice(0, 500);
    if (!clean || busy || revealing) return;
    const next: Turn[] = [...base, { role: "user", text: clean }];
    lastQuestionRef.current = clean;
    setTurns(next);
    setText("");
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const response = await fetch("/api/map/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          turns: next.slice(-8).map(({ role, text: body }) => ({ role, text: body })),
          origin: origin ? { latitude: origin.latitude, longitude: origin.longitude } : null,
        }),
      });
      const data = (await response.json().catch(() => null)) as { reply?: { answer: string; options?: Option[]; places: Place[]; offTopic?: boolean; grounded?: boolean }; error?: string } | null;
      if (!response.ok || !data?.reply) { setError(data?.error ?? "The assistant could not answer just now. Please try again."); return; }
      const full: Turn = { role: "assistant", text: data.reply.answer, places: data.reply.places, options: data.reply.options, offTopic: data.reply.offTopic, grounded: data.reply.grounded === true };
      const typingBase: Turn[] = [...next, { role: "assistant", text: "", typing: true }];
      setTurns(typingBase);
      revealAnswer(typingBase, full);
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

  function retry() {
    if (busy || revealing || !lastQuestionRef.current) return;
    const base = [...turns];
    while (base.length && base.at(-1)?.role === "user") base.pop();
    void ask(lastQuestionRef.current, base);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable)) return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function stopVoice() {
    try { voiceRef.current?.stop(); } catch {}
    voiceRef.current = null;
    setListening(false);
  }

  function toggleVoice() {
    if (listening) { stopVoice(); return; }
    if (busy || revealing) return;
    const recognition = speechRecognition();
    if (!recognition) {
      setNotice("Voice input is not available in this browser. Please type your question instead.");
      inputRef.current?.focus();
      return;
    }
    const base = text;
    let fallbackTried = false;
    recognition.lang = "en-NG";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      let transcript = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) transcript += event.results[index]?.[0]?.transcript ?? "";
      if (!transcript) return;
      setText(`${base}${base && !base.endsWith(" ") ? " " : ""}${transcript}`.replace(/\s+/g, " ").trimStart().slice(0, 500));
    };
    recognition.onerror = (event) => {
      if (event.error === "language-not-supported" && !fallbackTried) {
        fallbackTried = true;
        recognition.lang = "en-US";
        try { recognition.start(); return; } catch { stopVoice(); return; }
      }
      stopVoice();
    };
    recognition.onend = () => setListening(false);
    voiceRef.current = recognition;
    setListening(true);
    setNotice("");
    try { recognition.start(); } catch { stopVoice(); }
  }

  const empty = !turns.length && !busy && !error;
  const recent = empty ? recentPlaces() : [];
  const activeOrigin = originState === "granted" ? origin : null;

  return <section className={`${styles.root} page-full-bleed map-shell`} data-empty={empty ? "true" : "false"} aria-labelledby="map-assistant-title">
    <div className={styles.topbar}>
      <p className={styles.topbarTitle}>EPE LAWA directions assistant</p>
      <div className={styles.topbarActions}>
        <button type="button" className={styles.originChip} data-state={originState} onClick={requestOrigin} disabled={originState === "prompting"} title="Your location is only used to answer your question and is never saved.">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>
          <span>{originLabel()}</span>
        </button>
        <button type="button" className={styles.historyButton} data-on={lowData ? "true" : "false"} onClick={toggleLowData} aria-pressed={lowData}>
          <span>Low data</span>
        </button>
        <button type="button" ref={historyButtonRef} className={styles.historyButton} onClick={openHistory} aria-expanded={historyOpen}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
          <span>History</span>
        </button>
      </div>
    </div>
    {historyOpen ? <div className={styles.historyPanel} role="dialog" aria-label="Assistant history">
      <div className={styles.historyHead}>
        <h2>History</h2>
        <div className={styles.historyHeadActions}>
          {history.length ? <button type="button" className={styles.historyClear} onClick={clearHistory}>Clear all</button> : null}
          <button type="button" className={styles.historyClose} onClick={closeHistory} aria-label="Close history">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
          </button>
        </div>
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
        {recent.length ? <div className={styles.chipRow} role="group" aria-label="Places from your recent conversations">
          <span className={styles.chipLabel}>Recent</span>
          {recent.map((place) => <button key={`recent-${place.name}-${place.query}`} type="button" className={styles.chip} onClick={() => void ask(`How do I get to ${place.name}?`)}>{place.name}</button>)}
        </div> : null}
        <div className={styles.chipRow} role="group" aria-label="Starter questions">
          {STARTERS.map((starter) => <button key={starter} type="button" className={styles.chip} onClick={() => void ask(starter)}>{starter}</button>)}
        </div>
      </li>
      {turns.map((turn, index) => <li key={index} className={`${styles.message} ${turn.role === "user" ? styles.me : styles.bot}`}>
        <span className={styles.speaker}>{turn.role === "user" ? "YOU" : "EPE LAWA ASSISTANT"}</span>
        <p>{turn.text}</p>
        {turn.role === "assistant" && !turn.offTopic ? <div className={styles.turnActions}>
          <button type="button" className={styles.turnAction} onClick={() => void shareAnswer(turn)}>Share</button>
          <button type="button" className={styles.turnAction} onClick={() => void copyAnswer(turn)}>Copy</button>
          <button type="button" className={styles.turnAction} onClick={() => listenAnswer(turn, index)} aria-pressed={speakingIndex === index}>{speakingIndex === index ? "Stop" : "Listen"}</button>
          {turn.grounded ? <span className={styles.groundedBadge}>Grounded in live web search</span> : null}
        </div> : null}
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
        {turn.role === "assistant" && !turn.offTopic && turn.places?.length ? (() => {
          const placeList = turn.places ?? [];
          const nearestIndex = activeOrigin ? nearestPlaceIndex(placeList, activeOrigin) : -1;
          return <div className={styles.destinations}>
            {placeList.map((place, placeIndex) => {
              const point = coordinate(place);
              const km = activeOrigin && point && typeof place.latitude === "number" && typeof place.longitude === "number"
                ? distanceKm(activeOrigin, { latitude: place.latitude, longitude: place.longitude })
                : null;
              return <div key={`${place.name}-${place.query}`} className={styles.destination}>
                <div className={styles.destinationHeading}>
                  <span className={styles.pinIcon} aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg></span>
                  <div>
                    <strong>{place.name}</strong>
                    <span className={styles.pinStatus}>{pinStatusLabel(place)}</span>
                    {km !== null ? <span className={styles.distance}>
                      <span>{`≈ ${km.toFixed(1)} km from you`}</span>
                      {placeIndex === nearestIndex ? <span className={styles.closestBadge}>Closest to you</span> : null}
                    </span> : null}
                  </div>
                </div>
                {lowData ? <p className={styles.lowDataNote}>Map preview hidden to save data.</p> : <div className={styles.mapFrameWrap}>
                  <iframe title={`Google Maps preview for ${place.name}`} src={googleEmbedHref(place)} loading="lazy" referrerPolicy="no-referrer-when-downgrade" sandbox="allow-same-origin allow-scripts allow-popups allow-forms" />
                </div>}
                <div className={styles.destinationLinks}>
                  <a className={styles.directionsLink} href={directionsHref(place, activeOrigin)} target="_blank" rel="noopener noreferrer">
                    <span>{activeOrigin ? "Open directions from your location in Google Maps" : point ? "Open pinned directions in Google Maps" : "Search this destination in Google Maps"}</span>
                    <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17 17 7M7 7h10v10"/></svg>
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  <a className={styles.mapLink} href={googleMapHref(place)} target="_blank" rel="noopener noreferrer">Open larger map<svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17 17 7M7 7h10v10"/></svg><span className="sr-only"> (opens in a new tab)</span></a>
                  <a className={styles.mapLink} href={`/map/contribute?about=${encodeURIComponent(place.name || place.query)}`}>Wrong place? Report it</a>
                </div>
              </div>;
            })}
          </div>;
        })() : null}
      </li>)}
      {busy ? <li className={`${styles.message} ${styles.bot} ${styles.thinking}`} role="status"><span className="sr-only">The assistant is typing…</span><i /><i /><i /></li> : null}
    </ol>

    <div className={styles.composer}>
      {error ? <p className={styles.error} role="alert">{error}{lastQuestionRef.current ? <button type="button" className={styles.retry} onClick={retry}>Try again</button> : null}</p> : null}
      {notice ? <p className={styles.notice} role="status">{notice}</p> : null}
      <form className={styles.form} onSubmit={submit}>
        <label htmlFor={inputId} className="sr-only">Ask about directions or a place in Epe Division</label>
        <textarea id={inputId} ref={inputRef} rows={1} value={text} maxLength={500} placeholder="Ask anything…" onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void ask(text); } }} />
        <button type="button" className={styles.mic} data-listening={listening ? "true" : "false"} onClick={toggleVoice} aria-pressed={listening} aria-label={listening ? "Stop voice input" : "Dictate your question"}>
          <MicIcon />
        </button>
        <button type="submit" className={styles.send} disabled={busy || revealing || !text.trim()} aria-label="Ask the assistant">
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

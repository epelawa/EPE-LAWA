"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { findArea, searchAreas, type LocationContext } from "../../lib/map-location";
import styles from "./map-assistant.module.css";

export type GpsState = "idle" | "prompting" | "granted" | "denied" | "unavailable" | "timeout";

const GPS_PROBLEM: Partial<Record<GpsState, string>> = {
  denied: "Location access is blocked in your browser. Enter your area instead.",
  unavailable: "Your device couldn't find your location. Enter your area instead.",
  timeout: "Finding your location took too long. Enter your area instead.",
};

export const LOCATION_INTRO = "We can give you more relevant answers when we know your location. Allow location access or enter your area manually.";

/**
 * Asks for the visitor's location only after a tap. GPS is optional: if it is
 * refused, slow or missing, the card switches to a typed area with suggestions
 * (Epe Division towns, Lagos LGAs and districts, Nigerian states).
 */
export function LocationCard({ location, gps, onUseGps, onManual, onClear, intro = LOCATION_INTRO, autoFocus = false }: {
  location: LocationContext | null;
  gps: GpsState;
  onUseGps: () => void;
  onManual: (area: string) => void;
  onClear: () => void;
  intro?: string;
  autoFocus?: boolean;
}) {
  const [manual, setManual] = useState(false);
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState("");
  const inputId = useId();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const gpsProblem = GPS_PROBLEM[gps];
  const showManual = manual || Boolean(gpsProblem);

  useEffect(() => {
    if (showManual) inputRef.current?.focus();
  }, [showManual]);

  function handleManualSubmit(event: FormEvent) {
    event.preventDefault();
    const area = findArea(value) ?? searchAreas(value, 1)[0] ?? null;
    if (!value.trim() || !area) { setProblem("Pick your area from the suggestions, for example Epe, Ajah or Ikorodu LGA."); return; }
    setProblem("");
    setManual(false);
    setValue("");
    onManual(area.name);
  }

  if (location && !manual) {
    return <div className={styles.locationCard} role="group" aria-label="Your location">
      <p className={styles.locationNow}>
        <strong>{location.source === "gps" ? "Using your current location" : `Your area: ${location.label}`}</strong>
        <span>{location.source === "gps" ? "Approximate, about 100 m. Kept on this device only." : "Saved on this device. Directions start from here."}</span>
      </p>
      <div className={styles.locationActions}>
        <button type="button" className={styles.locationSecondary} onClick={() => setManual(true)}>Change</button>
        <button type="button" className={styles.locationSecondary} onClick={onClear}>Forget</button>
      </div>
    </div>;
  }

  const suggestions = searchAreas(value, 8);
  return <div className={styles.locationCard} role="group" aria-label="Share your location">
    <p className={styles.locationIntro}>{intro}</p>
    <div className={styles.locationActions}>
      <button type="button" className={styles.locationPrimary} onClick={onUseGps} disabled={gps === "prompting"} autoFocus={autoFocus && !showManual}>
        {gps === "prompting" ? "Finding you\u2026" : "Use my current location"}
      </button>
      {!showManual ? <button type="button" className={styles.locationSecondary} onClick={() => setManual(true)}>Enter manually</button> : null}
    </div>
    {gpsProblem ? <p className={styles.locationProblem} role="status">{gpsProblem}</p> : null}
    {showManual ? <form className={styles.locationForm} onSubmit={handleManualSubmit}>
      <label htmlFor={inputId}>Your area, town or state</label>
      <div className={styles.locationRow}>
        <input id={inputId} ref={inputRef} list={listId} value={value} autoComplete="off" enterKeyHint="done" maxLength={80}
          placeholder="e.g. Epe, Ajah, Ikorodu LGA" aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${inputId}-problem` : undefined}
          onChange={(event) => { setValue(event.target.value); setProblem(""); }} />
        <datalist id={listId}>
          {suggestions.map((area) => <option key={area.name} value={area.name}>{area.context}</option>)}
        </datalist>
        <button type="submit" className={styles.locationPrimary}>Confirm</button>
      </div>
      {problem ? <p id={`${inputId}-problem`} className={styles.locationProblem} role="alert">{problem}</p> : null}
      {location ? <button type="button" className={styles.locationLink} onClick={() => { setManual(false); setValue(""); }}>Keep {location.source === "gps" ? "current location" : location.label}</button> : null}
    </form> : null}
  </div>;
}

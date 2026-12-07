"use client";

import { useId, useState, type FormEvent } from "react";
import { searchAreas, type DestinationContext } from "../../lib/map-location";
import styles from "./map-assistant.module.css";

const EPE_DIVISION = "Epe Division, Lagos";

/**
 * "To" for the Map AI (owner brief, turn 101: "My location" plus a destination
 * picker). The visitor types or picks where they are going: places from the
 * latest answer (with their pins), towns in Epe Division, or any place name.
 * Every answer in this conversation is then about that destination.
 */
export function DestinationCard({ current, places, onPick, onClose }: {
  current: DestinationContext | null;
  /** Places in the latest answer; picking one keeps its pin. */
  places: Array<{ name: string; latitude?: number; longitude?: number }>;
  onPick: (destination: DestinationContext | null) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState("");
  const inputId = useId();
  const listId = useId();
  const typed = value.replace(/\s+/g, " ").trim().slice(0, 80);
  const towns = searchAreas(typed, 20).filter((area) => area.context === EPE_DIVISION).slice(0, 6);

  function choose(label: string) {
    const clean = label.replace(/\s+/g, " ").trim().slice(0, 80);
    if (clean.length < 2) return;
    const place = places.find((item) => item.name.toLowerCase() === clean.toLowerCase());
    const town = towns.find((area) => area.name.toLowerCase() === clean.toLowerCase());
    setValue("");
    onPick(place && typeof place.latitude === "number" && typeof place.longitude === "number"
      ? { kind: "place", label: place.name, latitude: place.latitude, longitude: place.longitude }
      : { kind: town ? "area" : "place", label: town?.name ?? clean });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    choose(value);
  }

  return <div className={styles.locationCard} role="group" aria-label="Where are you going?">
    <p className={styles.locationNow}>
      <strong>{current ? `Going to: ${current.label}` : "Where are you going?"}</strong>
      <span>Map AI answers about this place until you change it.</span>
    </p>
    <form className={styles.locationForm} onSubmit={submit}>
      <label htmlFor={inputId}>Destination</label>
      <div className={styles.locationRow}>
        <input id={inputId} list={listId} value={value} autoComplete="off" enterKeyHint="go" maxLength={80} autoFocus
          placeholder="e.g. Epe Fish Market, Noforija, a business" onChange={(event) => setValue(event.target.value)} />
        <datalist id={listId}>
          {places.map((place) => <option key={`p-${place.name}`} value={place.name}>In the latest answer</option>)}
          {towns.map((area) => <option key={`t-${area.name}`} value={area.name}>{area.context}</option>)}
        </datalist>
        <button type="submit" className={styles.locationPrimary} disabled={typed.length < 2}>Go</button>
      </div>
    </form>
    {places.length ? <div className={styles.locationActions} role="group" aria-label="Places in the latest answer">
      {places.slice(0, 4).map((place) => <button key={place.name} type="button" className={styles.locationSecondary} onClick={() => choose(place.name)}>{place.name}</button>)}
    </div> : null}
    <div className={styles.locationActions}>
      {current ? <button type="button" className={styles.locationSecondary} onClick={() => onPick(null)}>Clear destination</button> : null}
      <button type="button" className={styles.locationLink} onClick={onClose}>Close</button>
    </div>
  </div>;
}

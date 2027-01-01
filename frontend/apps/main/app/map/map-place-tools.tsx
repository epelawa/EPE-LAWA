"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { coordinatesShareUrl, mapPlace, MAX_SAVED_MAP_PLACES, parseSavedMapPlaces, sameMapPlace, SAVED_MAP_PLACES_KEY, type SavedMapPlace } from "../../lib/map-workspace";
import styles from "./map-assistant.module.css";

/** No AI call or automatic GPS prompt: these tools work directly with chosen coordinates. */
export default function MapPlaceTools({ selected, onSelect, onRoute, onClearRoute }: {
  selected: SavedMapPlace | null;
  onSelect: (place: SavedMapPlace | null) => void;
  onRoute: (place: SavedMapPlace) => void;
  onClearRoute: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<SavedMapPlace[]>([]);
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const id = useId();
  useEffect(() => { try { setSaved(parseSavedMapPlaces(localStorage.getItem(SAVED_MAP_PLACES_KEY))); } catch {} }, []);
  useEffect(() => { setName(selected?.name ?? ""); }, [selected]);

  function persist(next: SavedMapPlace[]) {
    try {
      localStorage.setItem(SAVED_MAP_PLACES_KEY, JSON.stringify(next));
      setSaved(next); setNote("Saved places updated on this browser only.");
    } catch { setNote("This browser could not save the change. Your saved places were not changed."); }
  }
  function save() {
    if (!selected) return;
    const point = mapPlace({ ...selected, name });
    if (!point) { setNote("Enter a name for this place."); return; }
    const rest = saved.filter((p) => !sameMapPlace(p, point));
    if (rest.length >= MAX_SAVED_MAP_PLACES) { setNote("You have 20 saved places. Remove one before saving another."); return; }
    persist([point, ...rest]);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const point = lat.trim() && lng.trim() ? mapPlace({ name: name.trim() || "Dropped pin", lat: Number(lat), lng: Number(lng) }) : null;
    if (!point) { setNote("Enter valid latitude (−90 to 90) and longitude (−180 to 180)."); return; }
    onSelect(point); setNote("");
  }
  async function copy() {
    if (!selected) return;
    try { await navigator.clipboard.writeText(coordinatesShareUrl(selected)); setNote("Map link copied."); }
    catch { setNote("The link could not be copied. Use Open location instead."); }
  }
  return <div className={styles.placeTools}>
    <button type="button" className={styles.locationSecondary} aria-expanded={open} onClick={() => setOpen((v) => !v)}>Places & coordinates{saved.length ? ` (${saved.length} saved)` : ""}</button>
    {selected ? <div className={styles.selectedPlace} role="group" aria-label="Selected map place">
      <strong>{selected.name}</strong><span>{selected.lat.toFixed(5)}, {selected.lng.toFixed(5)} · selected pin, not a verified address</span>
      <div className={styles.locationActions}>
        <button type="button" className={styles.locationPrimary} onClick={() => onRoute(selected)}>Route here</button>
        <button type="button" className={styles.locationSecondary} onClick={() => { setOpen(true); save(); }}>Save place</button>
        <button type="button" className={styles.locationSecondary} onClick={() => void copy()}>Copy map link</button>
        <a className={styles.locationSecondary} href={coordinatesShareUrl(selected)} target="_blank" rel="noopener noreferrer">Open location</a>
        <button type="button" className={styles.locationLink} onClick={() => onSelect(null)}>Dismiss pin</button>
      </div>
    </div> : null}
    {open ? <div className={styles.selectedPlace}>
      <p>Click the map, select an answer pin, or enter coordinates. Saved places stay in this browser. Only a chosen route’s endpoints are sent to the road router.</p>
      <form className={styles.coordinateForm} onSubmit={submit} aria-label="Select map coordinates">
        <label htmlFor={`${id}-name`}>Place name<input id={`${id}-name`} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoComplete="off" /></label>
        <label htmlFor={`${id}-lat`}>Latitude<input id={`${id}-lat`} value={lat} onChange={(e) => setLat(e.target.value)} inputMode="decimal" maxLength={24} autoComplete="off" /></label>
        <label htmlFor={`${id}-lng`}>Longitude<input id={`${id}-lng`} value={lng} onChange={(e) => setLng(e.target.value)} inputMode="decimal" maxLength={24} autoComplete="off" /></label>
        <button type="submit" className={styles.locationPrimary}>Show coordinates</button>
        {selected ? <button type="button" className={styles.locationSecondary} onClick={save}>Save with this name</button> : null}
      </form>
      {saved.length ? <ul className={styles.savedPlaces} aria-label="Saved places">{saved.map((place) => <li key={`${place.lat},${place.lng}`}>
        <button type="button" className={styles.locationSecondary} onClick={() => onSelect(place)}>{place.name}</button>
        <button type="button" className={styles.locationLink} aria-label={`Remove saved place ${place.name}`} onClick={() => persist(saved.filter((p) => !sameMapPlace(p, place)))}>Remove</button>
      </li>)}</ul> : <p>No saved places yet.</p>}
      <button type="button" className={styles.locationLink} onClick={onClearRoute}>Clear destination & route</button>
    </div> : null}
    {note ? <p role="status">{note}</p> : null}
  </div>;
}

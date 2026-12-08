/**
 * Unsaved form text survives leaving the app.
 *
 * Switching to another app to copy something can get EPE LAWA closed by Android
 * (or the admin gate shown again), which used to wipe a half-written story. Every
 * form that uses `useFormDraft` now keeps its typed values on this phone and puts
 * them back when the person returns:
 *
 * - kept in the same encrypted on-phone vault as the chat keys (AES-256-GCM, key in
 *   the Keychain / Keystore), so signing out removes every draft with it;
 * - written shortly after typing stops, and at once when the app goes to the
 *   background, so a kill right after switching apps loses nothing;
 * - removed when the form is saved, when the values match what is already saved
 *   on the server again, or after 14 days.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { readSealed, writeSealed } from "../features/chat/crypto/vault";

type Entry = { v: unknown; at: number };
type Store = Record<string, Entry>;

const DOC = "form-drafts";
const SAVE_DELAY_MS = 500;
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 40;
const MAX_CHARS = 400_000;

let store: Store | null = null;
let loading: Promise<Store> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let dirty = false;

function load(): Promise<Store> {
  if (store) return Promise.resolve(store);
  if (!loading) {
    loading = readSealed<Store>(DOC, {}).then(
      (value) => {
        const now = Date.now();
        const kept: Store = {};
        for (const [key, entry] of Object.entries(value && typeof value === "object" ? value : {})) {
          if (entry && typeof entry === "object" && typeof entry.at === "number" && now - entry.at < MAX_AGE_MS) kept[key] = entry;
        }
        store = { ...kept, ...(store ?? {}) };
        loading = null;
        return store;
      },
      () => {
        loading = null;
        store = store ?? {};
        return store;
      },
    );
  }
  return loading;
}

function write(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!dirty || !store) return;
  dirty = false;
  // Newest first; the oldest drafts go when there are too many or they are too big.
  const entries = Object.entries(store).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_ENTRIES);
  let total = 0;
  const trimmed: Store = {};
  for (const [key, entry] of entries) {
    total += JSON.stringify(entry.v).length;
    if (total > MAX_CHARS) break;
    trimmed[key] = entry;
  }
  store = trimmed;
  void writeSealed(DOC, trimmed).catch(() => undefined);
}

function schedule(): void {
  dirty = true;
  if (timer) clearTimeout(timer);
  timer = setTimeout(write, SAVE_DELAY_MS);
}

// Leaving the app (to copy text, answer a call...) writes at once instead of waiting.
AppState.addEventListener("change", (state) => {
  if (state !== "active") write();
});

export async function readFormDraft<T>(key: string): Promise<T | null> {
  const all = await load();
  return (all[key]?.v as T | undefined) ?? null;
}

export function saveFormDraft(key: string, value: unknown): void {
  void load().then((all) => {
    all[key] = { v: value, at: Date.now() };
    schedule();
  });
}

export function removeFormDraft(key: string): void {
  void load().then((all) => {
    if (!(key in all)) return;
    delete all[key];
    schedule();
  });
}

/** Sign-out: the sealed file goes with the vault; this clears what's in memory. */
export function clearFormDrafts(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  dirty = false;
  store = null;
  loading = null;
}

/** Default check: some text field (at any depth) holds more than spaces. */
function hasTypedText(value: unknown): boolean {
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(hasTypedText);
  if (value && typeof value === "object") return Object.values(value).some(hasTypedText);
  return false;
}

export type FormDraft = {
  /** True after unsaved values were put back into the form. */
  restored: boolean;
  /** Puts the form back the way it was before the draft was restored, and forgets the draft. */
  discard: () => void;
  /** Call after a successful save: forgets the draft. */
  clear: () => void;
};

/**
 * Keeps `value` (plain text / numbers / booleans) on the phone under `key` and
 * restores it once with `apply` when the form opens again.
 *
 * `ready` must be true only after the form holds its starting values (for an edit
 * screen: after the saved record was loaded into the fields), so a restored draft
 * is never overwritten by the server copy. `hasContent` says whether anything worth
 * keeping was typed (defaults filled in by the screen alone are not a draft).
 * A `null` key turns the draft off.
 */
export function useFormDraft<T>(
  key: string | null,
  value: T,
  apply: (saved: T) => void,
  options: { ready?: boolean; hasContent?: (value: T) => boolean } = {},
): FormDraft {
  const ready = options.ready ?? true;
  const hasContentRef = useRef(options.hasContent ?? hasTypedText);
  hasContentRef.current = options.hasContent ?? hasTypedText;
  const [restored, setRestored] = useState(false);
  const settledFor = useRef<string | null>(null);
  const baseline = useRef<string>("");
  const before = useRef<T | null>(null);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const serialized = JSON.stringify(value);

  // Restore once per key, after the form has its starting values.
  useEffect(() => {
    if (!key || !ready || settledFor.current === key) return;
    settledFor.current = key;
    baseline.current = serialized;
    const startedWith = value;
    let cancelled = false;
    void readFormDraft<T>(key).then((saved) => {
      if (cancelled || saved === null) return;
      if (JSON.stringify(saved) === baseline.current || !hasContentRef.current(saved)) { removeFormDraft(key); return; }
      before.current = startedWith;
      applyRef.current(saved);
      setRestored(true);
    }, () => undefined);
    return () => { cancelled = true; };
    // Only the key and readiness start a restore; later typing is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready]);

  // Keep what is typed; nothing is kept while it still matches the saved record.
  useEffect(() => {
    if (!key || settledFor.current !== key) return;
    if (serialized === baseline.current || !hasContentRef.current(value)) removeFormDraft(key);
    else saveFormDraft(key, value);
    // `serialized` stands for `value`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, serialized]);

  const clear = useCallback(() => {
    if (!key) return;
    baseline.current = serialized;
    before.current = null;
    setRestored(false);
    removeFormDraft(key);
  }, [key, serialized]);

  const discard = useCallback(() => {
    if (!key) return;
    const original = before.current;
    before.current = null;
    setRestored(false);
    if (original !== null) {
      baseline.current = JSON.stringify(original);
      applyRef.current(original);
    }
    removeFormDraft(key);
  }, [key]);

  return { restored, discard, clear };
}

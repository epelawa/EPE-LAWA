/**
 * Downloaded past shows: files in the app's private documents folder
 * (recordings/<id>.m4a) plus a small index (title, size, date). Downloads stay
 * until the listener deletes them; clearing the app cache (Retry after an
 * update) never touches them.
 */
import { Directory, File, Paths } from "expo-file-system";
import { create } from "zustand";
import { readJson, writeJson } from "../../lib/storage";
import { noteDownloadBytes, setDownloadActive } from "../data/meter";
import { fileNameFor, type Recording } from "./core";

const INDEX = "recordings.v1";

export type SavedShow = { id: string; title: string; recordedAt: string; durationSeconds: number | null; bytes: number; savedAt: number };
export type Progress = { written: number; total: number };

type DownloadsStore = {
  saved: Record<string, SavedShow>;
  progress: Record<string, Progress>;
  errors: Record<string, string>;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  download: (show: Recording) => Promise<void>;
  cancel: (id: string) => void;
  remove: (id: string) => void;
  removeAll: () => void;
};

const controllers = new Map<string, AbortController>();

function folder(): Directory {
  const dir = new Directory(Paths.document, "recordings");
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export function fileFor(id: string): File {
  return new File(folder(), fileNameFor(id));
}

function persist(saved: Record<string, SavedShow>) {
  void writeJson(INDEX, saved);
}

export const useDownloads = create<DownloadsStore>((set, get) => ({
  saved: {},
  progress: {},
  errors: {},
  hydrated: false,
  hydrate: async () => {
    if (get().hydrated) return;
    const stored = await readJson<Record<string, SavedShow>>(INDEX, {});
    const saved: Record<string, SavedShow> = {};
    for (const [id, show] of Object.entries(stored ?? {})) {
      try {
        const file = fileFor(id);
        if (file.exists && (file.size ?? 0) > 0) saved[id] = { ...show, bytes: file.size ?? show.bytes };
      } catch {
        // unreadable entry: drop it
      }
    }
    // Leftover partial files from an interrupted download.
    try {
      for (const entry of folder().list()) {
        const id = entry.name.replace(/\.m4a$/, "");
        if (entry instanceof File && !saved[id]) entry.delete();
      }
    } catch {
      // nothing to tidy
    }
    set({ saved, hydrated: true });
    persist(saved);
  },
  download: async (show) => {
    if (controllers.has(show.id) || get().saved[show.id]) return;
    const controller = new AbortController();
    controllers.set(show.id, controller);
    set((s) => ({ progress: { ...s.progress, [show.id]: { written: 0, total: 0 } }, errors: omit(s.errors, show.id) }));
    setDownloadActive(1);
    let lastWritten = 0;
    const target = fileFor(show.id);
    try {
      if (target.exists) target.delete();
      const file = await File.downloadFileAsync(show.audioUrl, target, {
        idempotent: true,
        signal: controller.signal,
        onProgress: ({ bytesWritten, totalBytes }) => {
          noteDownloadBytes(bytesWritten - lastWritten);
          lastWritten = bytesWritten;
          set((s) => ({ progress: { ...s.progress, [show.id]: { written: bytesWritten, total: totalBytes } } }));
        },
      });
      const bytes = file.size ?? lastWritten;
      if (bytes > lastWritten) noteDownloadBytes(bytes - lastWritten);
      const entry: SavedShow = { id: show.id, title: show.title, recordedAt: show.recordedAt, durationSeconds: show.durationSeconds, bytes, savedAt: Date.now() };
      const saved = { ...get().saved, [show.id]: entry };
      set((s) => ({ saved, progress: omit(s.progress, show.id) }));
      persist(saved);
    } catch {
      try {
        if (target.exists) target.delete();
      } catch {
        // partial file removed on next launch
      }
      const cancelled = controller.signal.aborted;
      set((s) => ({
        progress: omit(s.progress, show.id),
        errors: cancelled ? s.errors : { ...s.errors, [show.id]: "Download stopped. Check your connection and try again." },
      }));
    } finally {
      controllers.delete(show.id);
      setDownloadActive(-1);
    }
  },
  cancel: (id) => controllers.get(id)?.abort(),
  remove: (id) => {
    try {
      const file = fileFor(id);
      if (file.exists) file.delete();
    } catch {
      // already gone
    }
    const saved = omit(get().saved, id);
    set({ saved });
    persist(saved);
  },
  removeAll: () => {
    for (const id of Object.keys(get().saved)) get().remove(id);
  },
}));

function omit<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
}

export function totalSavedBytes(saved: Record<string, SavedShow>): number {
  return Object.values(saved).reduce((sum, show) => sum + (show.bytes || 0), 0);
}

/**
 * Where the mobile map assistant's user is, at the least precision that helps.
 * Mirrors the website's LocationContext rules: manual areas are names only;
 * GPS is rounded to ~110 m before it leaves the device. The chosen location
 * lives in memory for the current session only — no location history is kept.
 */

import { create } from "zustand";
import { coarse } from "./areas";

export type LocationSource = "gps" | "manual";

export type LocationContext = {
  source: LocationSource;
  /** Area name the user chose, or a short label for GPS ("Current location"). */
  label: string;
  /** Always true for manual areas and coarsened GPS. */
  approximate: boolean;
  latitude?: number;
  longitude?: number;
  kind?: "town" | "lga" | "state";
  updatedAt: number;
};

type MapLocationStore = {
  location: LocationContext | null;
  /** Set from a coarsened device GPS fix. */
  setGps: (latitude: number, longitude: number) => void;
  /** Set from the manual area picker (a known area name). */
  setManual: (areaName: string, kind?: LocationContext["kind"]) => void;
  clear: () => void;
};

export const useMapLocation = create<MapLocationStore>((set) => ({
  location: null,
  setGps: (latitude, longitude) =>
    set({
      location: { source: "gps", label: "Current location", approximate: true, latitude: coarse(latitude), longitude: coarse(longitude), updatedAt: Date.now() },
    }),
  setManual: (areaName, kind) =>
    set({ location: { source: "manual", label: areaName, kind, approximate: true, updatedAt: Date.now() } }),
  clear: () => set({ location: null }),
}));

export function currentLocation(): LocationContext | null {
  return useMapLocation.getState().location;
}

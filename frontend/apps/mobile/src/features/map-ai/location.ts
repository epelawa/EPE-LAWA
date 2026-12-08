/**
 * Where the mobile map assistant's user is, at the least precision that helps.
 * Manual areas are names only. The phone's position (GPS, Wi-Fi and mobile
 * signal) is rounded to ~11 m before it leaves the device, so directions start
 * from where the person really is. The chosen location
 * lives in memory for the current session only — no location history is kept.
 */

import { create } from "zustand";
import { precise } from "./areas";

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
  /** Set by a long press on the map: never replaced by a fresh fix. */
  pinned?: boolean;
  updatedAt: number;
};

/**
 * Where the person wants to go ("To"): a town in Epe Division or a place (from
 * an answer, the directory, or typed). A point is kept only when the place came
 * with one (a pin from an answer). Lives in memory for this conversation only.
 */
export type DestinationContext = {
  kind: "area" | "place";
  label: string;
  latitude?: number;
  longitude?: number;
};

type MapLocationStore = {
  location: LocationContext | null;
  destination: DestinationContext | null;
  setDestination: (destination: DestinationContext | null) => void;
  /** Set from the phone's position fix. */
  setGps: (latitude: number, longitude: number) => void;
  /** Set from a long press on the map ("I'm here"). */
  setPinned: (latitude: number, longitude: number) => void;
  /** Set from the manual area picker (a known area name). */
  setManual: (areaName: string, kind?: LocationContext["kind"]) => void;
  clear: () => void;
};

export const useMapLocation = create<MapLocationStore>((set) => ({
  location: null,
  destination: null,
  setDestination: (destination) => set({ destination }),
  setGps: (latitude, longitude) =>
    set({
      location: { source: "gps", label: "Current location", approximate: true, latitude: precise(latitude), longitude: precise(longitude), updatedAt: Date.now() },
    }),
  setPinned: (latitude, longitude) =>
    set({
      location: { source: "gps", label: "Point you set on the map", pinned: true, approximate: true, latitude: precise(latitude), longitude: precise(longitude), updatedAt: Date.now() },
    }),
  setManual: (areaName, kind) =>
    set({ location: { source: "manual", label: areaName, kind, approximate: true, updatedAt: Date.now() } }),
  clear: () => set({ location: null }),
}));

export function currentLocation(): LocationContext | null {
  return useMapLocation.getState().location;
}

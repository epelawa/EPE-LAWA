/**
 * Programme schedule queries — reads the same public data as the website's
 * radio pages: `radio_schedule` joined to `programmes`, published rows only,
 * active programmes only. `day_of_week` is 0=Sunday (matches JS getDay()).
 * No schedule rows exist yet in production, so callers must handle empty.
 */

import { useQuery } from "@tanstack/react-query";
import { rows, supabase } from "../../lib/supabase";

export type ScheduleSlot = {
  id: string;
  day_of_week: number;
  /** "HH:MM:SS" on the schedule's local (Lagos) reading. */
  starts_at: string;
  ends_at: string;
  note: string | null;
  programme: string;
};

type ScheduleRow = Omit<ScheduleSlot, "programme"> & {
  programmes: { name: string } | { name: string }[] | null;
};

export async function fetchWeekSchedule(): Promise<ScheduleSlot[]> {
  const data = await rows<ScheduleRow>(
    "radio_schedule",
    supabase()
      .from("radio_schedule")
      .select("id,day_of_week,starts_at,ends_at,note,programmes!inner(name)")
      .eq("publication_status", "published")
      .eq("programmes.publication_status", "published")
      .eq("programmes.is_active", true)
      .order("day_of_week")
      .order("starts_at")
      .limit(200),
  );
  return data.map(({ programmes, ...slot }): ScheduleSlot => {
    const programme = Array.isArray(programmes) ? programmes[0] : programmes;
    return { ...slot, programme: programme?.name ?? "" };
  });
}

export function useRadioSchedule() {
  return useQuery({
    queryKey: ["radio", "schedule"],
    queryFn: fetchWeekSchedule,
    staleTime: 5 * 60 * 1000,
  });
}

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Slots for a given day index (0 = Sunday, matching day_of_week). */
export function slotsForDay(slots: ScheduleSlot[], day: number): ScheduleSlot[] {
  return slots.filter((slot) => slot.day_of_week === day);
}

/** "06:30:00" → "6:30 AM" for reading aloud. */
export function formatTime(value: string): string {
  const [hours, minutes] = value.split(":");
  const h = Number(hours);
  if (!Number.isFinite(h)) return value;
  const suffix = h < 12 ? "AM" : "PM";
  const display = h % 12 === 0 ? 12 : h % 12;
  return `${display}:${minutes ?? "00"} ${suffix}`;
}

/** "HH:MM:SS" → minutes after midnight. */
function minutes(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

/** The slot on air at the given Lagos day/minute, if any. */
export function slotOnAir(slots: ScheduleSlot[], day: number, minuteOfDay: number): ScheduleSlot | null {
  return slots.find((slot) => slot.day_of_week === day && minutes(slot.starts_at) <= minuteOfDay && minuteOfDay < minutes(slot.ends_at)) ?? null;
}

/** The next published slot after the given Lagos day/minute (wraps around the week), with its day. */
export function nextSlotOn(slots: ScheduleSlot[], day: number, minuteOfDay: number): { slot: ScheduleSlot; day: number } | null {
  const ordered = [...slots].sort((a, b) => a.day_of_week - b.day_of_week || minutes(a.starts_at) - minutes(b.starts_at));
  const laterToday = ordered.find((slot) => slot.day_of_week === day && minutes(slot.starts_at) > minuteOfDay);
  if (laterToday) return { slot: laterToday, day };
  for (let step = 1; step <= 7; step += 1) {
    const probe = (day + step) % 7;
    const first = ordered.find((slot) => slot.day_of_week === probe);
    if (first) return { slot: first, day: probe };
  }
  return null;
}

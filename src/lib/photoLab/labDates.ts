import { addDays, dayKeyOf, dayStart } from "@/lib/shop/report/period";

/**
 * The lab's day (Europe/Chisinau): staff are reminded at 17:00, the lab takes
 * files until 17:10, and photos are normally ready the next day after 12:00.
 * Pure and client-safe.
 */
export const LAB_REMINDER_MINUTES = 17 * 60;
export const LAB_CUTOFF_MINUTES = 17 * 60 + 10;
const READY_MINUTES = 12 * 60;

/** Minutes since Chisinau midnight. */
export function chisinauMinutes(at: Date): number {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Chisinau", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(at)
    .split(":");
  return Number(h) * 60 + Number(m);
}

/** `HH:mm` of a Chisinau day as an instant (right on the days the clock changes). */
export function chisinauInstant(day: string, minutes: number): Date {
  const start = dayStart(day);
  for (const shift of [0, 60, -60]) {
    const at = new Date(start.getTime() + (minutes + shift) * 60_000);
    if (dayKeyOf(at) === day && chisinauMinutes(at) === minutes) return at;
  }
  return new Date(start.getTime() + minutes * 60_000);
}

/** Next day at 12:00; what leaves after the lab's 17:10 counts for the day after. */
export function expectedReadyAt(sentAt: Date): Date {
  const late = chisinauMinutes(sentAt) > LAB_CUTOFF_MINUTES;
  return chisinauInstant(addDays(dayKeyOf(sentAt), late ? 2 : 1), READY_MINUTES);
}

/** 17:00–17:10 = «now», later = «next shipment»; null before the reminder time. */
export function labCutoffState(at: Date): "now" | "passed" | null {
  const m = chisinauMinutes(at);
  if (m < LAB_REMINDER_MINUTES) return null;
  return m <= LAB_CUTOFF_MINUTES ? "now" : "passed";
}

/** «30.12» of a `YYYY-MM-DD` day. */
export const dayDotMonth = (day: string): string => `${day.slice(8, 10)}.${day.slice(5, 7)}`;

/** Top folder of the archive: «Peciati 30.12», a second shipment of the day «Peciati 30.12 (2)». */
export function shipmentFolderName(day: string, earlierToday: number): string {
  return `Peciati ${dayDotMonth(day)}${earlierToday > 0 ? ` (${earlierToday + 1})` : ""}`;
}

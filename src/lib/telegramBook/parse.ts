/**
 * Bookkeeping bot: what people type in the chat → values (pure, unit-tested).
 */
import { chisinauToday, isFutureDay, parseDay } from "@/lib/purchasing/paperInvoiceCore";

/**
 * «11 681,04», «11681.04», «11.681,04», «1,250,000», «250 лей», «1 250 MDL» → number.
 * One separator followed by 1–2 digits is the decimal point; groups of three after a
 * separator that appears several times (or before the decimal one) are thousands.
 * More than two decimals, zero, negatives and anything else → null.
 */
export function parseAmountText(raw: string): number | null {
  let s = (raw ?? "").toLowerCase().trim();
  s = s.replace(/(лей|леев|лея|lei|mdl|л\.?)$/u, "").trim();
  s = s.replace(/[\s\u00a0\u202f'’`]/g, "");
  if (!s || !/^\d[\d.,]*$/.test(s)) return null;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  let intPart = s;
  let frac = "";
  const sepIdx = Math.max(lastDot, lastComma);
  if (sepIdx >= 0) {
    const sep = s[sepIdx]!;
    const other = sep === "." ? "," : ".";
    const count = s.split(sep).length - 1;
    const tail = s.slice(sepIdx + 1);
    const hasOther = s.includes(other);
    if (hasOther) {
      // «11.681,04» / «11,681.04»: the last separator is decimal, the other one groups thousands.
      if (s.indexOf(other) > sepIdx) return null;
      intPart = s.slice(0, sepIdx);
      frac = tail;
      if (!/^\d{1,3}(?:[.,]\d{3})*$/.test(intPart) || intPart.includes(sep)) return null;
      intPart = intPart.split(other).join("");
    } else if (count > 1) {
      // «1,250,000» / «1.250.000»: thousands only.
      if (!/^\d{1,3}(?:[.,]\d{3})+$/.test(s)) return null;
      intPart = s.split(sep).join("");
    } else {
      intPart = s.slice(0, sepIdx);
      frac = tail;
    }
  }
  if (!/^\d+$/.test(intPart)) return null;
  if (frac && !/^\d{1,2}$/.test(frac)) return null;
  const n = Number(`${intPart}${frac ? `.${frac}` : ""}`);
  if (!Number.isFinite(n) || n <= 0 || n >= 100_000_000) return null;
  return Math.round(n * 100) / 100;
}

/** `future_no_year`: «28.12» typed on 27.12 — a day ahead without a year (ask for the year). */
export type DayParse = { ok: true; day: string } | { ok: false; error: "invalid" | "future" | "future_no_year" };

/** «30.12» without a year typed in the first days of January means last December. */
export const LAST_YEAR_JANUARY_DAYS = 15;

/** YYYY-MM-DD of `day` minus `n` days. */
export function shiftDay(day: string, n: number): string {
  const d = parseDay(day)!;
  return new Date(d.getTime() - n * 86_400_000).toISOString().slice(0, 10);
}

/**
 * «сегодня», «вчера», «26.12», «26.12.26», «26.12.2026», «26/12/2026», «2026-12-26» → YYYY-MM-DD
 * (Chișinău calendar). A day after today → «future». Without a year: this year; a day still ahead
 * → «future_no_year» (the bot asks for the year) — except a December day typed in the first
 * {@link LAST_YEAR_JANUARY_DAYS} days of January, which is last year («30.12» typed on 2 January).
 */
export function parseDayText(raw: string, now: Date = new Date()): DayParse {
  const s = (raw ?? "").toLowerCase().trim();
  const today = chisinauToday(now);
  if (/^(сегодня|azi|today)$/.test(s)) return { ok: true, day: today };
  if (/^(вчера|ieri|yesterday)$/.test(s)) return { ok: true, day: shiftDay(today, 1) };
  let y: number;
  let m: number;
  let d: number;
  let yearGiven = true;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  const dmy = /^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2}|\d{4}))?$/.exec(s);
  if (iso) {
    y = Number(iso[1]);
    m = Number(iso[2]);
    d = Number(iso[3]);
  } else if (dmy) {
    d = Number(dmy[1]);
    m = Number(dmy[2]);
    if (dmy[3]) {
      y = Number(dmy[3]);
      if (dmy[3].length === 2) y += 2000;
    } else {
      y = Number(today.slice(0, 4));
      yearGiven = false;
    }
  } else {
    return { ok: false, error: "invalid" };
  }
  const key = (yy: number) => `${String(yy).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  let day = key(y);
  if (!parseDay(day)) return { ok: false, error: "invalid" };
  if (!yearGiven && isFutureDay(day, now)) {
    const todayMonth = Number(today.slice(5, 7));
    const todayDay = Number(today.slice(8, 10));
    if (!(todayMonth === 1 && todayDay <= LAST_YEAR_JANUARY_DAYS && m === 12)) return { ok: false, error: "future_no_year" };
    day = key(y - 1);
    if (!parseDay(day)) return { ok: false, error: "invalid" };
  }
  if (isFutureDay(day, now)) return { ok: false, error: "future" };
  if (y < 2000) return { ok: false, error: "invalid" };
  return { ok: true, day };
}

/** A typed 13-digit IDNO (spaces allowed). */
export function parseIdnoText(raw: string): string | null {
  const s = (raw ?? "").replace(/[\s\u00a0]/g, "");
  return /^\d{13}$/.test(s) ? s : null;
}

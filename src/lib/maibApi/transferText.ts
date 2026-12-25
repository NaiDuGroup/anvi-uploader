/**
 * Text rules of a maib ordinary transfer (bookkeeping stage 4). BENEFICIARY_NAME
 * and INSTRUCTION_TO_BANK accept only: Latin A–Z a–z, Romanian Ă ă Â â Î î Ș ș
 * Ț ț, digits, space and . , ; : - / ' " ( ) & — anything else is a 400 from
 * the bank. Cyrillic is transliterated (Romanian-style: ш → ș, ц → ț, ч → ci),
 * typographic quotes / dashes / № are replaced, other characters dropped. Pure.
 */

/** Characters the bank accepts in the name and the purpose. */
export const TRANSFER_ALLOWED_CHAR = /[A-Za-z0-9ĂăÂâÎîȘșȚț .,;:\-/'"()&]/;
const ALLOWED_RE = /^[A-Za-z0-9ĂăÂâÎîȘșȚț .,;:\-/'"()&]*$/;

/** BENEFICIARY_NAME ≤ 150 including the 4-character «(R) » / «(N) » the bank adds. */
export const BENEFICIARY_NAME_MAX = 146;
export const PURPOSE_MAX = 420;
export const ADDRESS_MAX = 256;

const CYR: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "io", ж: "j", з: "z", и: "i", й: "i",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f",
  х: "h", ц: "ț", ч: "ci", ш: "ș", щ: "șci", ъ: "", ы: "î", ь: "", э: "e", ю: "iu", я: "ia",
  // Ukrainian / Romanian-Cyrillic letters seen in Moldovan names.
  є: "ie", і: "i", ї: "i", ґ: "g", ӂ: "j",
};

const PUNCT: Record<string, string> = {
  "«": '"', "»": '"', "„": '"', "“": '"', "”": '"', "‟": '"', "″": '"',
  "‘": "'", "’": "'", "‚": "'", "‛": "'", "`": "'", "´": "'", "′": "'",
  "–": "-", "—": "-", "‒": "-", "―": "-", "−": "-", "_": "-",
  "№": "nr.", "#": "nr.", "+": " ", "@": " ", "*": " ", "|": "/", "\\": "/",
  "[": "(", "]": ")", "{": "(", "}": ")", "<": "(", ">": ")",
  "!": ".", "?": ".", "%": " la suta", "=": " ", "~": "-", "^": " ", "$": " ", "€": " EUR",
  // Cedilla forms → comma-below (the bank lists Ș ș Ț ț).
  "Ş": "Ș", "ş": "ș", "Ţ": "Ț", "ţ": "ț",
  "\u00a0": " ", "\t": " ", "\n": " ", "\r": " ",
};

function translitChar(ch: string): string {
  if (ALLOWED_RE.test(ch)) return ch;
  if (PUNCT[ch] !== undefined) return PUNCT[ch]!;
  const lower = ch.toLowerCase();
  const cyr = CYR[lower];
  if (cyr !== undefined) {
    if (ch === lower || cyr === "") return cyr;
    // Upper case: capitalise the first letter (Щ → Șci).
    return cyr.charAt(0).toUpperCase() + cyr.slice(1);
  }
  // Latin with other diacritics (é, ü, ç, ő …) → the base letter.
  const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (base !== ch && ALLOWED_RE.test(base)) return base;
  return "";
}

/** Any text → only allowed characters, single spaces, trimmed. */
export function toTransferText(raw: string | null | undefined): string {
  if (!raw) return "";
  const out = Array.from(raw.normalize("NFC"), translitChar).join("");
  return out.replace(/\s+/g, " ").trim();
}

/** Characters the bank would refuse (distinct, in order of appearance). */
export function disallowedChars(text: string): string[] {
  const seen = new Set<string>();
  for (const ch of Array.from(text)) if (!ALLOWED_RE.test(ch)) seen.add(ch);
  return [...seen];
}

export type TransferTextProblem = "empty" | "too_long" | "bad_chars";

/** Problems of a name / purpose as it would be sent. */
export function checkTransferText(text: string, max: number): TransferTextProblem[] {
  const problems: TransferTextProblem[] = [];
  if (!text.trim()) problems.push("empty");
  if (Array.from(text).length > max) problems.push("too_long");
  if (disallowedChars(text).length > 0) problems.push("bad_chars");
  return problems;
}

/** Cuts to `max` characters on a word boundary when one is near. */
export function cutText(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const cut = chars.slice(0, max).join("");
  const space = cut.lastIndexOf(" ");
  return (space > max - 20 ? cut.slice(0, space) : cut).replace(/[\s,;:-]+$/, "");
}

/** Supplier name for BENEFICIARY_NAME: transliterated, ≤ 146 characters. */
export function beneficiaryName(raw: string): string {
  return cutText(toTransferText(raw), BENEFICIARY_NAME_MAX);
}

/** `2026-02-19…` → `19.02.2026` (UTC date part of an ISO string). */
function dmy(iso: string | null): string | null {
  if (!iso) return null;
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : null;
}

/**
 * Purpose in Romanian, Latin only: «Plata pentru factura X din 19.02.2026» /
 * «Plata pentru facturile X din …, Y din …». When the list does not fit in
 * 420 characters the tail becomes «si inca N facturi».
 */
export function invoicePurpose(
  invoices: ReadonlyArray<{ document: string; issueDate: string | null }>,
  /** Tail like «TVA 20» (the owner's habit), kept whole when the list is cut. */
  tail?: string | null,
): string {
  const end = tail ? ` ${toTransferText(tail)}` : "";
  const items = invoices.map((i) => {
    const d = dmy(i.issueDate);
    return toTransferText(d ? `${i.document} din ${d}` : i.document);
  });
  if (items.length === 0) return `Plata pentru marfa${end}`;
  const head = items.length === 1 ? "Plata pentru factura " : "Plata pentru facturile ";
  const full = head + items.join(", ") + end;
  if (Array.from(full).length <= PURPOSE_MAX) return full;
  for (let n = items.length - 1; n >= 1; n--) {
    const text = `${head}${items.slice(0, n).join(", ")} si inca ${items.length - n} facturi${end}`;
    if (Array.from(text).length <= PURPOSE_MAX) return text;
  }
  return cutText(full, PURPOSE_MAX);
}

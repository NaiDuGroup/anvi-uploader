/**
 * «Бумажная накладная» — pure part (no Prisma; safe for client components and unit tests).
 *
 * A supplier invoice received on paper is a `PurchaseInvoice` row with `source = "paper"`,
 * stored with `eFacturaStatus = PAPER_EFACTURA_STATUS` so it counts everywhere a signed
 * e-Factura counts (see the schema comment on `PurchaseInvoice.source`).
 * The server side (create / edit / delete / «Верно») is `paperInvoices.ts`; the admin form,
 * the API routes and a future Telegram bot all go through it.
 */
import { z } from "zod";
import { EFACTURA_STATUS } from "@/lib/efactura/types";
import { CASH_SOURCES } from "@/lib/settlements/cashPaid";
import { isSafeKeyPath } from "@/lib/uploads/keyPath";
import { dayKeyOf } from "@/lib/shop/report/period";
import { FREE_PAPER_SERIA, purchaseDocument, visibleNumber } from "./purchaseDocument";

export { FREE_PAPER_SERIA } from "./purchaseDocument";

export const PAPER_SOURCE = "paper";
export const EFACTURA_SOURCE = "efactura";

/** Stored e-Factura status of a paper row: «accepted by buyer», a member of every live set. */
export const PAPER_EFACTURA_STATUS: number = EFACTURA_STATUS.ACCEPTED_BUYER;

/** Uploads-bucket prefix of the photos: outside `uploads/` and `layouts/`, so never expired. */
export const PAPER_PHOTO_PREFIX = "paper-invoices/";

export const PAPER_MAX_PHOTOS = 10;
export const PAPER_MAX_PHOTO_BYTES = 20 * 1024 * 1024;

/** Duplicate guard: same total ±0.01 within this many days (or the same number). */
export const PAPER_DUPLICATE_DAYS = 10;

export function isPaperSource(source: string | null | undefined): boolean {
  return source === PAPER_SOURCE;
}

// ── Number ──────────────────────────────────────────────────────────────────

/** Cyrillic letters that look like Latin ones (a series typed on a Russian keyboard). */
const LOOKALIKE: Record<string, string> = {
  А: "A", В: "B", С: "C", Е: "E", Н: "H", К: "K", М: "M", О: "O", Р: "P", Т: "T", Х: "X", У: "Y",
};

export type PaperNumberError = "empty" | "efactura_number" | "too_long";

export type ParsedPaperNumber =
  | { ok: true; seria: string; number: string; kind: "standard" | "free" }
  | { ok: false; error: PaperNumberError };

/**
 * «AAX0546002», «AAX 0546002», «ААХ-0546002», «№ AAX0546002» → seria AAX + number 0546002
 * (Moldovan paper invoice: 3 letters + 7 digits). An e-Factura number (E + 2 letters +
 * 9 digits) is refused: that invoice comes from e-Factura by itself. Anything else is kept
 * as typed (letters, digits, «/», «-», «.») under the seria {@link FREE_PAPER_SERIA}.
 */
export function parsePaperInvoiceNumber(raw: string): ParsedPaperNumber {
  let s = (raw ?? "").normalize("NFC").trim().toUpperCase();
  s = s.replace(/[АВСЕНКМОРТХУ]/g, (ch) => LOOKALIKE[ch] ?? ch);
  s = s.replace(/^(?:№|NR\.?|N\.|NO\.?)\s*/, "").trim();
  if (!s) return { ok: false, error: "empty" };
  const compact = s.replace(/[\s\-_.№]+/g, "");
  if (/^E[A-Z]{2}\d{9}$/.test(compact)) return { ok: false, error: "efactura_number" };
  const std = /^([A-Z]{3})(\d{7})$/.exec(compact);
  if (std) return { ok: true, seria: std[1]!, number: std[2]!, kind: "standard" };
  const free = s.replace(/\s+/g, " ").replace(/[^A-Z0-9/\-. ]+/g, "").trim().replace(/ /g, "");
  if (!free) return { ok: false, error: "empty" };
  if (free.length > 40) return { ok: false, error: "too_long" };
  return { ok: true, seria: FREE_PAPER_SERIA, number: free, kind: "free" };
}

/**
 * The number as people see it: «AAX0546002», a free one as typed («12/45»), never the
 * internal «BF» seria or «#2» tail (see `purchaseDocument`).
 */
export function paperDocument(seria: string, number: string): string {
  return purchaseDocument(seria, number);
}

/**
 * Comparable document key of the visible number: case, spaces, separators and the
 * internal tail do not matter («AAX 0546002», «AAX0546002#2» → «AAX0546002»).
 */
export function documentKey(seria: string, number: string): string {
  return purchaseDocument(seria, number).toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** The internal number of a repeat: «0546002», «0546002#2», «0546002#3»… */
export function repeatNumber(number: string, n: number): string {
  const base = visibleNumber(number);
  return n <= 1 ? base : `${base}#${n}`;
}

// ── VAT ─────────────────────────────────────────────────────────────────────

export const PAPER_VAT_MODES = ["20", "8", "0", "none", "amount"] as const;
export type PaperVatMode = (typeof PAPER_VAT_MODES)[number];

const cents = (n: number): number => Math.round(n * 100);

/** Total incl. VAT + mode → VAT and ex-VAT sums (2 decimals). null = typed VAT is impossible. */
export function computePaperVat(
  total: number,
  mode: PaperVatMode,
  typedVat?: number | null,
): { vatAmount: number; totalExVat: number } | null {
  const t = cents(total);
  let v: number;
  if (mode === "20") v = Math.round((t * 20) / 120);
  else if (mode === "8") v = Math.round((t * 8) / 108);
  else if (mode === "amount") {
    if (typedVat == null || !Number.isFinite(typedVat)) return null;
    v = cents(typedVat);
    if (v < 0 || v > t) return null;
  } else v = 0;
  return { vatAmount: v / 100, totalExVat: (t - v) / 100 };
}

// ── Payment ─────────────────────────────────────────────────────────────────

export const PAPER_PAYMENT_MODES = ["unpaid", "cash", "card"] as const;
export type PaperPaymentMode = (typeof PAPER_PAYMENT_MODES)[number];

/** Receipt reference written on a paper invoice paid by the company card. */
export const PAPER_CARD_RECEIPT_REF = "Оплачено картой фирмы (бумажная накладная)";

/** How a stored row is paid, for the edit form. */
export function paperPaymentModeOf(row: {
  cashPaidAt: Date | string | null;
  receiptSettledAt: Date | string | null;
  receiptMethod: string | null;
}): PaperPaymentMode {
  if (row.cashPaidAt) return "cash";
  if (row.receiptSettledAt && row.receiptMethod === "card") return "card";
  return "unpaid";
}

// ── Input ───────────────────────────────────────────────────────────────────

const DAY = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => parseDay(s) !== null, { message: "invalid_day" });

/** «YYYY-MM-DD» → that day at 12:00 UTC (the same calendar day in Chișinău and UTC). */
export function parseDay(raw: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const d = new Date(`${raw}T12:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw ? null : d;
}

/** A paper invoice is Moldovan: the supplier IDNO is 13 digits (as the form hint says). */
export const PAPER_IDNO_PATTERN = /^\d{13}$/;

/** «Сегодня» in Chișinău, YYYY-MM-DD. */
export function chisinauToday(now: Date = new Date()): string {
  return dayKeyOf(now);
}

/** A day after today (Chișinău) — an invoice or a payment cannot be dated in the future. */
export function isFutureDay(day: string, now: Date = new Date()): boolean {
  return day > chisinauToday(now);
}

/**
 * Key of a photo uploaded through `POST …/paper/photos` (or the multipart API):
 * `paper-invoices/<idno|unknown>/<ms>-<8 chars>-<name>.<ext>` (see `buildPaperPhotoKey`).
 */
const PHOTO_KEY_RE = /^paper-invoices\/[0-9A-Za-z]{1,20}\/\d{10,16}-[A-Za-z0-9_-]{8}-[A-Za-z0-9_-]{1,60}\.(?:jpg|png|webp|heic|heif|pdf)$/;

export function isPaperPhotoKey(key: string): boolean {
  return key.length <= 400 && key.startsWith(PAPER_PHOTO_PREFIX) && isSafeKeyPath(key) && PHOTO_KEY_RE.test(key);
}

const MONEY = z.coerce.number().finite();

/** A day not after today (Chișinău): «future_day» otherwise. */
const PAST_DAY = DAY.refine((s) => !isFutureDay(s), { message: "future_day" });

export const paperPaymentSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("unpaid") }),
  z.object({ mode: z.literal("cash"), source: z.enum(CASH_SOURCES).default("unknown"), paidAt: PAST_DAY.nullish() }),
  z.object({ mode: z.literal("card"), paidAt: PAST_DAY.nullish() }),
]);
export type PaperPaymentInput = z.infer<typeof paperPaymentSchema>;

export const paperInvoiceInputSchema = z.object({
  supplierIdno: z.string().trim().regex(PAPER_IDNO_PATTERN, { message: "invalid_idno" }),
  supplierName: z.string().trim().min(1).max(200),
  number: z.string().trim().min(1).max(60),
  issueDate: PAST_DAY,
  totalAmount: MONEY.refine((n) => n > 0 && n < 100_000_000, { message: "invalid_total" }),
  vatMode: z.enum(PAPER_VAT_MODES),
  vatAmount: MONEY.nullish(),
  note: z.string().trim().max(1000).nullish(),
  photoKeys: z
    .array(z.string().refine(isPaperPhotoKey, { message: "invalid_photo_key" }))
    .min(1)
    .max(PAPER_MAX_PHOTOS),
  payment: paperPaymentSchema.default({ mode: "unpaid" }),
  /** Save even when the duplicate guard warns. */
  force: z.boolean().optional(),
});
export type PaperInvoiceInput = z.infer<typeof paperInvoiceInputSchema>;

/**
 * Edit: any subset of the create fields (photos = the new full list). A partial update:
 * a field not sent keeps its value — `payment` has no default here (on create it is
 * «не оплачена»), so a PATCH with only the amount never resets «оплачено наличными».
 */
export const paperInvoicePatchSchema = paperInvoiceInputSchema.partial().extend({
  payment: paperPaymentSchema.optional(),
  force: z.boolean().optional(),
});
export type PaperInvoicePatch = z.infer<typeof paperInvoicePatchSchema>;

// ── Lock once paid ──────────────────────────────────────────────────────────

/**
 * A paper invoice that is being paid: in a maib payment order that is not cancelled /
 * refused, or with confirmed payment links. Its amount and VAT are fixed then, and it
 * cannot be marked «оплачено наличными / картой» (the form disables those fields).
 */
export interface PaperInvoiceLock {
  /** Active maib payment order (our document number); null = none. */
  orderNumber: string | null;
  /** Confirmed, non-stale payment links on it (MDL; 0 = none). */
  allocated: number;
}

export const isPaperLocked = (lock: PaperInvoiceLock | null | undefined): boolean =>
  !!lock && (lock.orderNumber !== null || Math.round(lock.allocated * 100) > 0);

/**
 * Pure check of an edit against the lock; the error code or null. `before` / `after`
 * in cents; `payment` = the requested payment mode (undefined = not sent).
 */
export function paperEditBlock(input: {
  lock: PaperInvoiceLock;
  before: { total: number; vat: number; exVat: number };
  after: { total: number; vat: number; exVat: number };
  payment?: PaperPaymentMode;
}): PaperErrorCode | null {
  const allocated = Math.round(input.lock.allocated * 100);
  if (allocated > 0 && input.after.total < allocated) return "below_allocated";
  const moneyChanged =
    input.after.total !== input.before.total || input.after.vat !== input.before.vat || input.after.exVat !== input.before.exVat;
  if (isPaperLocked(input.lock) && moneyChanged) return "locked_amount";
  if (input.payment !== undefined && input.payment !== "unpaid") {
    if (allocated > 0) return "linked_payment_mode";
    if (input.lock.orderNumber !== null) return "in_order_payment_mode";
  }
  return null;
}

// ── Photos ──────────────────────────────────────────────────────────────────

const PHOTO_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "application/pdf": "pdf",
};
const EXT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  pdf: "application/pdf",
};

/** `accept` of the file input. */
export const PAPER_PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.pdf";

/** Content type of an allowed photo / scan (by type, else by extension), or null. */
export function paperPhotoContentType(fileName: string, contentType?: string | null): string | null {
  const t = (contentType ?? "").toLowerCase().split(";")[0]!.trim();
  if (PHOTO_TYPES[t]) return t;
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  return EXT_TYPES[ext] ?? null;
}

export function paperPhotoKind(key: string): "image" | "pdf" | "heic" {
  const ext = key.toLowerCase().split(".").pop() ?? "";
  if (ext === "pdf") return "pdf";
  if (ext === "heic" || ext === "heif") return "heic";
  return "image";
}

/** `paper-invoices/<idno>/<ms>-<rand>-<safe name>` (extension follows the content type). */
export function buildPaperPhotoKey(idno: string, fileName: string, contentType: string, now: number, rand: string): string {
  const ext = PHOTO_TYPES[contentType] ?? "bin";
  const base = fileName
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\.[^.]*$/, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60) || "photo";
  const safeIdno = idno.replace(/[^0-9A-Za-z]/g, "").slice(0, 20) || "unknown";
  return `${PAPER_PHOTO_PREFIX}${safeIdno}/${now}-${rand}-${base}.${ext}`;
}

// ── Duplicate guard ─────────────────────────────────────────────────────────

export interface DuplicateCandidate {
  id: string;
  seria: string;
  number: string;
  totalAmount: number | null;
  issueDate: Date | null;
  source: string;
}

export interface DuplicateWarning {
  kind: "same_number" | "same_total";
  id: string;
  document: string;
  issueDate: string | null;
  total: number | null;
  source: "paper" | "efactura";
}

const DAY_MS = 86_400_000;

/**
 * Same supplier's invoices (any source) that look like the one being entered: the same
 * number, or the same total ±0.01 dated within {@link PAPER_DUPLICATE_DAYS} days.
 */
export function findDuplicateWarnings(
  entry: { seria: string; number: string; totalAmount: number; issueDate: Date; excludeId?: string | null },
  existing: readonly DuplicateCandidate[],
): DuplicateWarning[] {
  const key = documentKey(entry.seria, entry.number);
  const out: DuplicateWarning[] = [];
  for (const e of existing) {
    if (entry.excludeId && e.id === entry.excludeId) continue;
    const sameNumber = documentKey(e.seria, e.number) === key;
    const sameTotal =
      e.totalAmount != null &&
      Math.abs(cents(e.totalAmount) - cents(entry.totalAmount)) <= 1 &&
      e.issueDate != null &&
      Math.abs(e.issueDate.getTime() - entry.issueDate.getTime()) <= PAPER_DUPLICATE_DAYS * DAY_MS + DAY_MS / 2;
    if (!sameNumber && !sameTotal) continue;
    out.push({
      kind: sameNumber ? "same_number" : "same_total",
      id: e.id,
      document: paperDocument(e.seria, e.number),
      issueDate: e.issueDate ? e.issueDate.toISOString() : null,
      total: e.totalAmount,
      source: isPaperSource(e.source) ? "paper" : "efactura",
    });
  }
  return out;
}

// ── Errors (Russian, shown in the toast as is) ──────────────────────────────

export const PAPER_ERROR_TEXT = {
  invalid_body: "Проверьте поля: номер, дата, сумма, НДС и хотя бы одно фото",
  future_day: "Дата не может быть позже сегодняшнего дня",
  invalid_idno: "IDNO поставщика — 13 цифр",
  invalid_photo_key: "Фото не найдено: загрузите его ещё раз через форму накладной",
  number_empty: "Укажите номер накладной",
  efactura_number: "Это номер e-Factura — такая фактура придёт сама из e-Factura, вводить её не нужно",
  number_too_long: "Номер слишком длинный (до 40 знаков)",
  number_taken: "Накладная с таким номером уже есть у другого поставщика",
  vat_invalid: "НДС не может быть больше суммы накладной или меньше нуля",
  not_found: "Бумажная накладная не найдена",
  not_paper: "Это фактура из e-Factura — её нельзя менять или удалять здесь",
  has_payments: "К накладной привязаны подтверждённые платежи — сначала отвяжите их в «Сопоставлении оплат»",
  in_payment_order: "Накладная уже в платёжке maib — удалить нельзя",
  linked_payment_mode: "К накладной привязаны платежи — отметить её оплаченной наличными или картой нельзя, сначала отвяжите их",
  in_order_payment_mode: "Накладная уже в платёжке maib — отметить её оплаченной наличными или картой нельзя",
  locked_amount: "Накладная уже оплачивается (платёжка maib или подтверждённый платёж) — сумму и НДС менять нельзя. Сначала отмените платёжку или отвяжите платёж",
  below_allocated: "Сумма меньше уже подтверждённой оплаты по накладной — сначала отвяжите платёж",
  duplicate: "Похоже, такая накладная уже есть",
  photo_type: "Можно jpg, png, webp, heic или pdf",
  photo_size: "Файл больше 20 МБ",
  photo_count: "Не больше 10 фото на накладную",
  forbidden: "Нет прав на бумажные накладные",
  failed: "Не удалось сохранить накладную",
} as const;
export type PaperErrorCode = keyof typeof PAPER_ERROR_TEXT;

export function numberErrorCode(e: PaperNumberError): PaperErrorCode {
  return e === "efactura_number" ? "efactura_number" : e === "too_long" ? "number_too_long" : "number_empty";
}

import { normalizePhoneDigits } from "@/lib/phoneNormalize";
import { isWorkshopLine } from "@/lib/photoLab/linePlace";
import { ORDER_STAFF_NOTES_MAX } from "@/lib/orderNotesLimit";

/**
 * «Объединить в один заказ»: which orders may become one, and what the kept
 * order's price and notes are. Pure and client-safe: the dialog, the server
 * (under the row locks, `orderMergeServer.ts`) and the tests share it.
 */

/** Orders of one merge at most (one client uploads items one by one: 4–10 in practice). */
export const ORDER_MERGE_MAX = 20;

/** Not started yet. Everything else is printing or later; ISSUE first needs its problem solved. */
export const MERGEABLE_ORDER_STATUSES = ["NEW", "IN_PROGRESS", "SENT_TO_WORKSHOP"] as const;

export interface MergeOrderFacts {
  id: string;
  orderNumber: number;
  phone: string;
  clientId: string | null;
  isDealerClient: boolean;
  status: string;
  /** "studio" | "shop" */
  source: string;
  isPaid: boolean;
  paymentStatus: string;
  deleted: boolean;
  merged: boolean;
  /** On an invoice that is not cancelled (drafts too). */
  invoiced: boolean;
  price: number | null;
  notes: string | null;
  /** Stock variants the order still waits for (`procurementMeta`, plain «stock_variant» entries). */
  waitingVariantIds: string[];
  /** In line order. `catalogVariantId`: the stock variant of a mug / notebook / pen line. */
  lines: { id: string; productionStatus: string; catalogVariantId: string | null; workPlace?: string | null }[];
}

export type MergeProblemCode =
  | "too_few"
  | "too_many"
  | "not_found"
  | "deleted"
  | "already_merged"
  | "shop_order"
  | "paid"
  | "invoiced"
  | "issue"
  | "printing"
  | "no_lines"
  | "different_phone"
  | "different_client"
  | "price_type"
  | "stage"
  | "stock_wait"
  | "notes_too_long";

export interface MergeProblem {
  code: MergeProblemCode;
  /** Numbers of the orders in the way (empty = the whole selection). */
  orderNumbers: number[];
}

/** Last 8 digits: the same Moldovan number however it was typed. Shorter numbers as they are. */
export function mergePhoneKey(phone: string): string {
  return normalizePhoneDigits(phone).slice(-8);
}

function isStarted(o: MergeOrderFacts): boolean {
  return (
    (o.status !== "ISSUE" && !(MERGEABLE_ORDER_STATUSES as readonly string[]).includes(o.status)) ||
    o.lines.some((l) => l.productionStatus === "PRINTING" || l.productionStatus === "DONE")
  );
}

/** Why these orders cannot be merged (empty = they can). Every reason at once, so the dialog can name them all. */
export function mergeProblems(orders: readonly MergeOrderFacts[]): MergeProblem[] {
  const out: MergeProblem[] = [];
  const add = (code: MergeProblemCode, hit: readonly MergeOrderFacts[]) => {
    if (hit.length > 0) out.push({ code, orderNumbers: hit.map((o) => o.orderNumber) });
  };
  if (orders.length < 2) out.push({ code: "too_few", orderNumbers: [] });
  if (orders.length > ORDER_MERGE_MAX) out.push({ code: "too_many", orderNumbers: [] });

  add("already_merged", orders.filter((o) => o.merged));
  add("deleted", orders.filter((o) => o.deleted && !o.merged));
  add("shop_order", orders.filter((o) => o.source === "shop"));
  add("paid", orders.filter((o) => o.isPaid || o.paymentStatus === "paid"));
  add("invoiced", orders.filter((o) => o.invoiced));
  add("issue", orders.filter((o) => o.status === "ISSUE"));
  add("printing", orders.filter(isStarted));
  add("no_lines", orders.filter((o) => o.lines.length === 0));

  const phones = new Set(orders.map((o) => mergePhoneKey(o.phone)));
  if (phones.size > 1 || phones.has("")) out.push({ code: "different_phone", orderNumbers: [] });
  if (new Set(orders.flatMap((o) => (o.clientId ? [o.clientId] : []))).size > 1) {
    out.push({ code: "different_client", orderNumbers: [] });
  }
  if (new Set(orders.map((o) => o.isDealerClient)).size > 1) out.push({ code: "price_type", orderNumbers: [] });

  // Only the workshop has stages before the start: an order of photos alone never goes there.
  const live = orders.filter((o) => o.lines.some(isWorkshopLine) && (MERGEABLE_ORDER_STATUSES as readonly string[]).includes(o.status));
  const sent = live.filter((o) => o.status === "SENT_TO_WORKSHOP");
  if (sent.length > 0 && sent.length < live.length) add("stage", sent);

  // A receipt fills mug / notebook / pen shortages per order and variant: a pen that already has its
  // stock would hide the shortage of another line waiting for the same pen (`singleVariantOrderStock.ts`).
  add(
    "stock_wait",
    orders.filter((o) =>
      o.waitingVariantIds.some((v) => orders.some((p) => p.id !== o.id && p.lines.some((l) => l.catalogVariantId === v))),
    ),
  );
  return out;
}

/** Kept order first, the others by number: the order of the lines in the merged order. */
export function mergeSequence<T extends { id: string; orderNumber: number }>(orders: readonly T[], keepId: string): T[] {
  return [...orders].sort((a, b) => Number(b.id === keepId) - Number(a.id === keepId) || a.orderNumber - b.orderNumber);
}

/** The number that stays unless the admin picks another: the oldest order. */
export function defaultKeepId(orders: readonly { id: string; orderNumber: number }[]): string | null {
  return [...orders].sort((a, b) => a.orderNumber - b.orderNumber)[0]?.id ?? null;
}

/** Sum of the prices; null when any order has none (a partial sum would look like the full one). */
export function mergedPrice(prices: readonly (number | null)[]): number | null {
  let bani = 0;
  for (const p of prices) {
    if (p == null) return null;
    bani += Math.round(p * 100);
  }
  return bani / 100;
}

const noteKey = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[\s.,;:!?…«»"'()–—-]+/g, " ")
    .trim();

const escapeRe = (n: number) => `#0*${n}\\.(\\d+)`;

/**
 * One note out of all of them. A text every order has is written once, as it
 * is; otherwise each text says its positions («#12322.2: …»), because the
 * client wrote it about that item. References a note already holds from an
 * earlier merge are renumbered. `sequence` as {@link mergeSequence} gives it.
 */
export function mergedNotes(
  sequence: readonly { orderNumber: number; notes: string | null; lineCount: number }[],
): string | null {
  const keep = sequence[0];
  if (!keep) return null;
  const kept = `#${String(keep.orderNumber).padStart(4, "0")}`;
  const texts = new Map<string, { text: string; owners: number; positions: number[]; referenced: boolean }>();
  let offset = 0;
  for (const o of sequence) {
    const start = offset;
    offset += o.lineCount;
    const raw = o.notes?.trim();
    if (!raw) continue;
    let referenced = false;
    const text = raw.replace(new RegExp(escapeRe(o.orderNumber), "g"), (_, n: string) => {
      referenced = true;
      return `${kept}.${start + Number(n)}`;
    });
    const key = noteKey(text) || text;
    const entry = texts.get(key) ?? { text, owners: 0, positions: [], referenced };
    entry.owners += 1;
    for (let i = 1; i <= o.lineCount; i++) entry.positions.push(start + i);
    texts.set(key, entry);
  }
  if (texts.size === 0) return null;
  return [...texts.values()]
    .map((e) =>
      e.owners === sequence.length || e.referenced
        ? e.text
        : `${e.positions.map((p) => `${kept}.${p}`).join(", ")}: ${e.text}`,
    )
    .join("\n");
}

export function notesTooLong(notes: string | null): boolean {
  return (notes?.length ?? 0) > ORDER_STAFF_NOTES_MAX;
}

/** Status of the merged order: work already started in the studio stays started. */
export function mergedStatus(statuses: readonly string[]): string {
  if (statuses.includes("SENT_TO_WORKSHOP")) return "SENT_TO_WORKSHOP";
  return statuses.includes("IN_PROGRESS") ? "IN_PROGRESS" : "NEW";
}

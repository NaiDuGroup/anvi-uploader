/**
 * Order history drawer («Istoric — #9812»): turns raw `OrderLog` rows into
 * plain sentences «Vera (studio) a marcat comanda ca urgentă», an icon kind,
 * optional status chips and what an edit changed (`orderHistoryChanges.ts`). Pure, client-safe.
 * Raw action / field keys are never shown: unknown ones read «a modificat comanda».
 */
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { Locale } from "@/lib/i18n";
import { isLinePlace } from "@/lib/photoLab/linePlace";
import { MERGE_LOG_ACTIONS } from "@/lib/orderMerge/orderMergeLog";
import { orderHash } from "@/lib/orderMerge/orderHash";
import { layoutIssueReasonLabel } from "@/lib/layoutIssueClient";
import { lineTypeKey, lineTypeLabel } from "@/lib/productTypeIcons";
import { notesDelta, parseOrderEditChanges, type OrderEditChange } from "@/lib/orderEditDiff";
import { describeOrderChanges, notesTexts, type HistoryChangeBlock } from "@/lib/orderHistoryChanges";
import { NAME_HINTS_LEFT_ACTION, parseNameHintFindings, type NameHintFinding } from "@/lib/orderTypeHint/nameHintTrace";

export interface HistoryEntry {
  id: string;
  action: string;
  field: string | null;
  oldValue: string | null;
  newValue: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  userName: string;
  userRole: string;
  /** Number of the order the entry belongs to, when that one was merged into the shown order. */
  fromOrder?: number | null;
}

/** Round icon of an entry (colour + lucide icon picked by the panel). */
export type HistoryIconKind =
  | "created"
  | "status"
  | "urgency"
  | "payment"
  | "payment_problem"
  | "price"
  | "file_added"
  | "file_removed"
  | "file_replaced"
  | "problem"
  | "problem_cleared"
  | "shipping"
  | "client"
  | "edit"
  | "merged"
  | "deleted"
  | "restored"
  | "cancelled";

export interface DescribedHistoryEntry {
  kind: HistoryIconKind;
  /** Verb phrase after the actor («a schimbat statusul»), or a whole sentence when `showActor` is false. */
  text: string;
  showActor: boolean;
  /** Old → new status codes, drawn as coloured chips. */
  status?: { from: string | null; to: string | null; scope: "order" | "line" };
  /** Small grey lines under the sentence. */
  details: string[];
  /** What an edit changed: «Добавлено / Удалено / Изменено». */
  changes?: HistoryChangeBlock[];
}

type T = TranslationDictionary;

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

function money(v: unknown, t: T): string {
  const n = num(v);
  return n == null ? t.orderHistory.empty : t.orderHistory.money(n);
}

function lineCode(entry: HistoryEntry): string {
  return str(entry.metadata?.lineCode) ?? "?";
}

function fee(entry: HistoryEntry): number {
  return num(entry.metadata?.feeMdl) ?? 0;
}

/** Old / new file names of a per-file replace (`replacedFileName` / `newFileName`), null for older entries. */
export function replacedFileNames(entry: Pick<HistoryEntry, "metadata">): { oldName: string; newName: string } | null {
  const oldName = str(entry.metadata?.replacedFileName);
  const newName = str(entry.metadata?.newFileName);
  return oldName && newName ? { oldName, newName } : null;
}

/** « · было 3 стр., стало 10»: the replaced file had another number of pages. */
function pagesNote(entry: Pick<HistoryEntry, "metadata">, t: T): string {
  const p = entry.metadata?.pages as { from?: unknown; to?: unknown } | undefined;
  return p ? ` · ${t.orderHistory.pagesChanged(num(p.from), num(p.to))}` : "";
}

/** «Vera», «Clientul»: the actor shown first. */
export function actorName(entry: Pick<HistoryEntry, "userName" | "userRole">, t: T): string {
  if (entry.userRole === "client" && entry.userName === "Client") return capitalize(t.orderHistory.roles.client);
  if (entry.userRole === "unknown") return capitalize(t.orderHistory.roles.unknown);
  return entry.userName;
}

/** Role in simple words («studio», «atelier», «dealer»), null when the name already says it. */
export function actorRole(entry: Pick<HistoryEntry, "userName" | "userRole">, t: T): string | null {
  const roles = t.orderHistory.roles;
  if (entry.userRole === "unknown" || (entry.userRole === "client" && entry.userName === "Client")) return null;
  switch (entry.userRole) {
    case "admin":
    case "superadmin":
    case "workshop":
    case "client":
    case "dealer":
      return roles[entry.userRole];
    case "customer":
      return roles.client;
    default:
      return roles.unknown;
  }
}

export function capitalize(s: string): string {
  return s.length > 0 ? s[0]!.toLocaleUpperCase() + s.slice(1) : s;
}

function describeField(entry: HistoryEntry, t: T): DescribedHistoryEntry {
  const h = t.orderHistory;
  const to = entry.newValue;
  const from = entry.oldValue;
  const base = (kind: HistoryIconKind, text: string, details: string[] = []): DescribedHistoryEntry => ({
    kind,
    text,
    showActor: true,
    details,
  });
  switch (entry.field) {
    case "status":
      return { ...base("status", h.statusChanged), status: { from, to, scope: "order" } };
    case "isPrio":
      return base("urgency", to === "true" ? h.urgentOn : h.urgentOff);
    case "isPaid": {
      if (to !== "true") return base("payment", h.paidOff);
      const provider = str(entry.metadata?.paymentProvider);
      return base("payment", provider ? h.paidOnline(capitalize(provider)) : h.paidOn);
    }
    case "price":
      if (num(to) == null) return base("price", h.priceCleared);
      if (num(from) == null) return base("price", h.priceSet(money(to, t)));
      return base("price", h.priceChanged(money(from, t), money(to, t)));
    case "notes":
      return base("edit", h.notesChanged, notesTexts(notesDelta(from, to), t).map(capitalize));
    case "phone":
      return base("edit", h.phoneChanged(from || h.notSet, to || h.notSet));
    case "clientName":
      return base("client", h.clientNameChanged(from || h.notSet, to || h.notSet));
    case "clientId":
      return base("client", to ? h.clientLinked : h.clientCleared);
    case "issueReason":
      return to ? base("problem", h.issueSet(to)) : base("problem_cleared", h.issueCleared);
    case "approval_feedback":
      return base("edit", h.approvalFeedback, to ? [h.comment(to)] : []);
    case "trackingNumber":
      return to ? base("shipping", h.trackingSet(to)) : base("shipping", h.trackingCleared);
    case "shippedAt":
      return base("shipping", to ? h.shippedOn : h.shippedOff);
    case "order_structure": {
      const changes = describeOrderChanges(parseOrderEditChanges(entry.metadata), t);
      return { ...base("edit", h.edited), ...(changes.length > 0 ? { changes } : {}) };
    }
    default:
      return base("edit", h.edited);
  }
}

/** One history entry as a plain sentence (without the actor) + icon + chips + details. */
export function describeHistoryEntry(entry: HistoryEntry, t: T): DescribedHistoryEntry {
  const h = t.orderHistory;
  const plain = (kind: HistoryIconKind, text: string, details: string[] = []): DescribedHistoryEntry => ({
    kind,
    text,
    showActor: true,
    details,
  });
  const urgencyFee = (mdl: number) => t.dealerUrgency.amount(mdl);

  switch (entry.action) {
    case "order_created":
      return plain("created", h.created);
    case "status_changed": {
      const status = { from: entry.oldValue, to: entry.newValue, scope: "order" as const };
      if (entry.metadata?.derived === true) {
        return { kind: "status", text: capitalize(h.statusDerived), showActor: false, status, details: [] };
      }
      return { ...plain("status", h.statusChanged), status };
    }
    case "line_status_changed":
      return {
        ...plain("status", h.lineStatusChanged(lineCode(entry))),
        status: { from: entry.oldValue, to: entry.newValue, scope: "line" },
      };
    case "line_place_changed": {
      const place = (v: string | null) => (isLinePlace(v) ? t.photoLab.place[v] : t.photoLab.place.workshop);
      return plain("edit", t.photoLab.historyPlace(lineCode(entry), place(entry.oldValue), place(entry.newValue)));
    }
    case "line_lab_status": {
      const l = t.photoLab;
      if (entry.newValue === "RECEIVED") return plain("shipping", l.historyReceived(lineCode(entry)));
      if (entry.newValue === "QUEUED") return plain("shipping", l.historyQueued(lineCode(entry)));
      return plain("shipping", entry.metadata?.byHand === true ? l.historySentByHand(lineCode(entry)) : l.historySent(lineCode(entry)));
    }
    case "line_studio_done":
      return plain("status", t.photoLab.historyStudio(lineCode(entry), entry.newValue === "DONE"));
    case "line_layout_flagged": {
      const note = str(entry.metadata?.note);
      const reason = layoutIssueReasonLabel(t.layoutIssue, str(entry.metadata?.reason));
      return plain("problem", h.layoutFlagged(lineCode(entry), reason), note ? [h.comment(note)] : []);
    }
    case "line_layout_cleared":
      return plain("problem_cleared", h.layoutCleared(lineCode(entry)));
    case "line_canvas_edge":
      return plain("edit", h.canvasEdgeChanged(lineCode(entry), entry.newValue === "white"));
    case "line_workshop_cut":
      return plain("edit", h.workshopCutChanged(lineCode(entry), entry.newValue === "purcell"));
    case "line_workshop_layout":
      return plain("edit", h.workshopLayoutChanged(lineCode(entry), entry.newValue === "butt"));
    case "line_workshop_sheet":
      return plain("edit", h.workshopSheetChanged(lineCode(entry), entry.newValue === "A3+" ? "A3+" : "A4+"));
    case "line_layout_fixed": {
      const names = replacedFileNames(entry);
      return plain(
        "file_replaced",
        names ? h.fileReplaced(lineCode(entry), names.oldName, names.newName) + pagesNote(entry, t) : h.layoutFixed(lineCode(entry)),
      );
    }
    case "line_file_replaced": {
      const names = replacedFileNames(entry);
      return plain(
        "file_replaced",
        names ? h.fileReplaced(lineCode(entry), names.oldName, names.newName) + pagesNote(entry, t) : h.fileReplacedShort(lineCode(entry)),
      );
    }
    case "field_updated":
      return describeField(entry, t);
    case "file_added":
      return plain("file_added", h.fileAdded(str(entry.metadata?.fileName) ?? h.empty));
    case "file_removed":
      return plain("file_removed", h.fileRemoved(str(entry.metadata?.fileName) ?? h.empty));
    case "file_updated":
      return plain("file_replaced", h.fileUpdated(str(entry.metadata?.fileName) ?? h.empty));
    case MERGE_LOG_ACTIONS.kept:
      return plain("merged", t.orderMerge.historyKept(absorbedNumbers(entry)), mergeDetails(entry, t));
    case MERGE_LOG_ACTIONS.absorbed: {
      const n = num(entry.metadata?.orderNumber);
      return plain("merged", t.orderMerge.historyAbsorbed(n == null ? "?" : orderHash(n)));
    }
    case "deleted":
      return plain("deleted", h.deleted);
    case "restored":
      return plain("restored", h.restored);
    case "payment_mismatch":
      return plain(
        "payment_problem",
        h.paymentMismatch(money(entry.metadata?.paidMdl, t), money(entry.metadata?.totalMdl ?? entry.oldValue, t)),
      );
    case "payment_bank_pending":
      return plain("payment_problem", h.paymentBankPending);
    case "payment_needs_check":
      return plain("payment_problem", h.paymentNeedsCheck);
    case "payment_to_agree":
      return plain("payment_problem", entry.metadata?.checked === false ? h.paymentToAgreeUnchecked : h.paymentToAgree);
    case "payment_attempts_exhausted":
      return plain("payment_problem", h.paymentAttemptsExhausted);
    case "dealer_edited": {
      let stored = parseOrderEditChanges(entry.metadata);
      if (stored.length === 0) {
        // Older entries: the price (old → new) and a notes flag only.
        const from = num(entry.oldValue);
        const to = num(entry.newValue);
        const old: OrderEditChange[] = [];
        if (from !== to) old.push({ kind: "price", from, to });
        if (entry.metadata?.notesChanged === true) old.push({ kind: "notes" });
        stored = old;
      }
      const changes = describeOrderChanges(stored, t);
      return { ...plain("edit", h.dealerEdited), ...(changes.length > 0 ? { changes } : {}) };
    }
    case "cancelled_by_dealer": {
      const reason = str(entry.metadata?.reason);
      return {
        ...plain("cancelled", h.dealerCancelled, reason ? [h.reason(reason)] : []),
        status: { from: entry.oldValue, to: entry.newValue, scope: "order" },
      };
    }
    case "urgency_dealer_on":
      return plain("urgency", h.urgencyDealerOn(t.dealerUrgency.feeShort(fee(entry))));
    case "urgency_dealer_off":
      return plain("urgency", h.urgencyDealerOff);
    case "urgency_staff_off":
      return plain("urgency", h.urgencyStaffOff(urgencyFee(fee(entry))));
    case "urgency_fee_waived":
      return plain("price", h.urgencyFeeWaived(urgencyFee(fee(entry))));
    case NAME_HINTS_LEFT_ACTION: {
      const findings = parseNameHintFindings(entry.metadata);
      if (findings.length === 0) return plain("edit", h.edited);
      return plain(
        "edit",
        h.nameHintsLeft({
          quantity: findings.some((f) => f.kind === "quantity"),
          type: findings.some((f) => f.kind === "type"),
        }),
        nameHintDetails(findings, t),
      );
    }
    default:
      return plain("edit", h.edited);
  }
}

interface MergedOrderMeta {
  orderNumber: number;
  lineCodes: string[];
}

/** Orders of a merge as its log entry holds them, the kept one first. */
function mergedOrdersOf(entry: HistoryEntry): MergedOrderMeta[] {
  const raw = entry.metadata?.orders;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((o: unknown) => {
    const row = o as { orderNumber?: unknown; lines?: unknown } | null;
    const n = num(row?.orderNumber);
    if (n == null) return [];
    const lines = Array.isArray(row?.lines) ? row.lines : [];
    return [{ orderNumber: n, lineCodes: lines.flatMap((l: { lineCode?: unknown } | null) => str(l?.lineCode) ?? []) }];
  });
}

function absorbedNumbers(entry: HistoryEntry): string {
  return mergedOrdersOf(entry).slice(1).map((o) => orderHash(o.orderNumber)).join(", ") || "?";
}

/** «#12323 → #12322.2/4» per absorbed order, then the sum when it changed. */
function mergeDetails(entry: HistoryEntry, t: T): string[] {
  const rows = mergedOrdersOf(entry)
    .slice(1)
    .map((o) => t.orderMerge.historyOrder(orderHash(o.orderNumber), o.lineCodes.join(", ")));
  // Both empty: no price, or a reader who may not see money.
  const priced = entry.oldValue !== entry.newValue;
  return priced ? [...rows, t.orderMerge.historyPrice(money(entry.oldValue, t), money(entry.newValue, t))] : rows;
}

/** Small lines under «оставил(а) 1 шт…»: one per file for quantities, one per suggested type. */
function nameHintDetails(findings: readonly NameHintFinding[], t: T): string[] {
  const h = t.orderHistory;
  const quantities = findings.flatMap((f) => (f.kind === "quantity" ? [h.nameHintQuantity(f.named, f.file)] : []));
  const filesByTarget = new Map<string, string[]>();
  for (const f of findings) {
    if (f.kind !== "type") continue;
    filesByTarget.set(f.target, [...(filesByTarget.get(f.target) ?? []), f.file]);
  }
  const more = (list: readonly string[], max: number): string[] =>
    list.length > max ? [...list.slice(0, max), h.nameHintMore(list.length - max)] : [...list];
  return [
    ...more(quantities, 5),
    ...[...filesByTarget].map(([target, files]) => {
      const key = lineTypeKey(target);
      return h.nameHintType(key ? lineTypeLabel(key, t) : t.admin.newOrderPage.typeHint.set, more(files, 3).join(", "));
    }),
  ];
}

/** Translated status name for a chip, null when the code is unknown (chip hidden). */
export function historyStatusLabel(code: string | null, scope: "order" | "line", t: T): string | null {
  if (!code) return null;
  if (scope === "line") {
    const v = (t.lineStatus as unknown as Record<string, unknown>)[code];
    return code === code.toUpperCase() && typeof v === "string" ? v : null;
  }
  const v = (t.statuses as Record<string, string>)[code];
  return typeof v === "string" ? v : null;
}

const NOISE_WINDOW_MS = 2 * 60 * 1000;

/**
 * Old «order_structure» rows written by every admin save (no details): the one
 * right after the order was created by the same person says nothing → hidden.
 */
export function isNoiseEntry(entry: HistoryEntry, all: readonly HistoryEntry[]): boolean {
  if (entry.action !== "field_updated" || entry.field !== "order_structure") return false;
  if (parseOrderEditChanges(entry.metadata).length > 0) return false;
  const at = Date.parse(entry.createdAt);
  return all.some((e) => {
    if (e.action !== "order_created" || e.userName !== entry.userName) return false;
    const created = Date.parse(e.createdAt);
    return at >= created && at - created <= NOISE_WINDOW_MS;
  });
}

export function visibleHistoryEntries<E extends HistoryEntry>(entries: readonly E[]): E[] {
  return entries.filter((e) => !isNoiseEntry(e, entries));
}

const LOCALE_TAGS: Record<Locale, string> = { ro: "ro-RO", ru: "ru-RU", en: "en-GB" };

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** «Azi», «Ieri», «Miercuri, 5 noiembrie» (year added when not this year). */
export function historyDayLabel(date: Date, locale: Locale, t: T, now: Date = new Date()): string {
  if (dayKey(date) === dayKey(now)) return t.orderHistory.today;
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (dayKey(date) === dayKey(y)) return t.orderHistory.yesterday;
  const label = new Intl.DateTimeFormat(LOCALE_TAGS[locale] ?? "ro-RO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" as const } : {}),
  }).format(date);
  return capitalize(label);
}

export function historyTime(iso: string, locale: Locale): string {
  return new Date(iso).toLocaleTimeString(LOCALE_TAGS[locale] ?? "ro-RO", { hour: "2-digit", minute: "2-digit" });
}

/** Entries (newest first) grouped by local day, keeping their order. */
export function groupHistoryByDay<E extends HistoryEntry>(
  entries: readonly E[],
  locale: Locale,
  t: T,
  now: Date = new Date(),
): { key: string; label: string; entries: E[] }[] {
  const groups: { key: string; label: string; entries: E[] }[] = [];
  for (const e of entries) {
    const d = new Date(e.createdAt);
    const key = dayKey(d);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.entries.push(e);
    else groups.push({ key, label: historyDayLabel(d, locale, t, now), entries: [e] });
  }
  return groups;
}

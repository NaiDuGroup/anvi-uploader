import { photoRecordQuote, photoSizeOfPaperType } from "@/lib/shop/photoLineRecord";

/**
 * Where an order line is made (`OrderLine.workPlace`) and how far a lab line
 * is (`OrderLine.labStatus`). Photos (and photo magnets) are printed by an
 * outside photo lab, everything else in the workshop; staff may change it.
 *
 * - Null `workPlace` = a line from before the photo lab: made in the workshop.
 *   Nothing of an old order changes. New lines always get a place on create.
 * - `productionStatus` of a lab line mirrors its lab state (WAITING → PRINTING
 *   → DONE), so every rule that counts lines («all done», the dealer's edit
 *   lock, the merge of started orders) keeps working without knowing the lab.
 *
 * Pure and client-safe.
 */
export const LINE_PLACES = ["workshop", "lab", "studio"] as const;
export type LinePlace = (typeof LINE_PLACES)[number];

export const LAB_STATUSES = ["QUEUED", "SENT", "RECEIVED"] as const;
export type LabStatus = (typeof LAB_STATUSES)[number];

export function isLinePlace(v: unknown): v is LinePlace {
  return typeof v === "string" && (LINE_PLACES as readonly string[]).includes(v);
}

/** Where the line is made; an old or unknown value = the workshop. */
export function linePlaceOf(line: { workPlace?: string | null }): LinePlace {
  return isLinePlace(line.workPlace) ? line.workPlace : "workshop";
}

export const isWorkshopLine = (line: { workPlace?: string | null }): boolean => linePlaceOf(line) === "workshop";
export const isLabLine = (line: { workPlace?: string | null }): boolean => linePlaceOf(line) === "lab";

export interface PlaceFacts {
  productType: string;
  shopLineData?: unknown;
  files: readonly { paperType?: string | null }[];
}

/**
 * The place a product is made by default: photo lines go to the lab, all other
 * lines to the workshop as always. A paper line that holds a document or a size
 * the lab does not print next to its photos stays with the workshop (the staff
 * can split it or send it by hand). «Studio» is never a default.
 */
export function defaultLinePlace(line: PlaceFacts): LinePlace {
  if (line.productType !== "paper_print" || !photoRecordQuote(line.shopLineData)) return "workshop";
  return line.files.every((f) => photoSizeOfPaperType(f.paperType) !== null) ? "lab" : "workshop";
}

/** `productionStatus` a lab state stands for; a line inside a shipment being sent counts as started. */
export function productionStatusOfLab(labStatus: string | null, sending = false): "WAITING" | "PRINTING" | "DONE" {
  if (labStatus === "RECEIVED") return "DONE";
  return labStatus === "SENT" || sending ? "PRINTING" : "WAITING";
}

/** Made outside the workshop and not finished: the order cannot be ready while it exists. */
export function isOutstandingElsewhere(line: { workPlace?: string | null; productionStatus: string }): boolean {
  return !isWorkshopLine(line) && line.productionStatus !== "DONE";
}

export function isLabOutstanding(line: { workPlace?: string | null; productionStatus?: string }): boolean {
  return isLabLine(line) && line.productionStatus !== "DONE";
}

/** Statuses that tell someone the order is finished: refused while photos are at the lab. */
export const READY_ORDER_STATUSES = ["WORKSHOP_READY", "READY_IN_STUDIO", "RETURNED_TO_STUDIO", "DELIVERED"] as const;

/** Order statuses in which an order is still being made and the parts line is shown. */
const LIVE_STATUSES: readonly string[] = ["NEW", "IN_PROGRESS", "SENT_TO_WORKSHOP", "WORKSHOP_PRINTING", "WORKSHOP_READY", "READY_IN_STUDIO", "RETURNED_TO_STUDIO", "ISSUE"];

export interface LabPartLine {
  workPlace?: string | null;
  productionStatus?: string;
  labStatus?: string | null;
  labError?: unknown;
  /** Set while a shipment is being sent and after it left. */
  labShipmentId?: string | null;
  /** Expected ready date of that shipment (ISO). */
  labShipment?: { readyAt: string | null } | null;
  files?: readonly { copies: number }[];
}

export type LabPartState =
  /** Not handed over yet. */
  | "not_handed"
  /** Waits for the next shipment. */
  | "queued"
  /** Left out of the last shipment: a file must be fixed. */
  | "problem"
  /** Its shipment is being built. */
  | "sending"
  | "at_lab"
  | "received";

export interface LabPart {
  state: LabPartState;
  /** Photos (copies) not back yet; all of them when received. */
  photos: number;
  /** Latest expected date of the lines at the lab (ISO), for `at_lab`. */
  readyAt: string | null;
}

const photosOf = (lines: readonly LabPartLine[]): number =>
  lines.reduce((n, l) => n + (l.files ?? []).reduce((k, f) => k + Math.max(0, f.copies), 0), 0);

/** How far one lab line is. */
export function labLineState(l: LabPartLine): LabPartState {
  if (l.productionStatus === "DONE" || l.labStatus === "RECEIVED") return "received";
  if (l.labStatus === "SENT") return "at_lab";
  if (l.labError != null) return "problem";
  if (l.labStatus !== "QUEUED") return "not_handed";
  return l.labShipmentId ? "sending" : "queued";
}

/** The least advanced state speaks for the lab part of the order. */
const STATE_ORDER: readonly LabPartState[] = ["problem", "not_handed", "queued", "sending", "at_lab", "received"];

/** The lab part of an order, or null when nothing of it is made at the lab. */
export function labPartOf(lines: readonly LabPartLine[]): LabPart | null {
  const lab = lines.filter(isLabLine);
  if (lab.length === 0) return null;
  const states = lab.map(labLineState);
  const state = STATE_ORDER.find((s) => states.includes(s))!;
  const open = lab.filter((_, i) => states[i] !== "received");
  const dates = lab.flatMap((l, i) => (states[i] === "at_lab" && l.labShipment?.readyAt ? [l.labShipment.readyAt] : [])).sort();
  return { state, photos: photosOf(open.length > 0 ? open : lab), readyAt: dates[dates.length - 1] ?? null };
}

/**
 * «Ждём лабораторию»: everything the studio and the workshop do is done and
 * only the photos are missing. A label over the stored status, not a status of
 * its own. A photo-only order waits once its photos have left.
 */
export function waitsForLab(order: { status: string; orderLines?: readonly LabPartLine[] }): boolean {
  const lines = order.orderLines ?? [];
  if (!LIVE_STATUSES.includes(order.status) || order.status === "ISSUE") return false;
  if (!lines.some(isLabOutstanding)) return false;
  const rest = lines.filter((l) => !isLabLine(l));
  if (rest.length > 0) return rest.every((l) => l.productionStatus === "DONE");
  return lines.every((l) => labLineState(l) === "at_lab" || labLineState(l) === "received");
}

/**
 * «Передать в работу» has something to do: the order is not started, or some
 * of its photos were never handed over.
 */
export function canStartWork(order: { status: string; orderLines?: readonly LabPartLine[] }): boolean {
  const lines = order.orderLines ?? [];
  if (lines.length === 0) return false;
  const unhanded = lines.some((l) => isLabLine(l) && labLineState(l) === "not_handed");
  if (order.status === "NEW" || order.status === "IN_PROGRESS") return unhanded || lines.some(isWorkshopLine);
  return unhanded && (order.status === "SENT_TO_WORKSHOP" || order.status === "WORKSHOP_PRINTING");
}

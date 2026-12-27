import type { MergeProblemCode } from "@/lib/orderMerge/orderMergeRules";

/** «Объединить в один заказ»: selection in the orders list, the dialog, refusals, history, trash. */
export interface OrderMergeDictionary {
  /** Checkbox of a row (aria-label). */
  select: (orderNumber: string) => string;
  selected: (count: number) => string;
  /** One order ticked: what to do next. */
  selectMore: string;
  merge: string;
  clear: string;
  /** Quiet button on an order row: other open orders from the same phone. */
  samePhone: (count: number) => string;

  title: string;
  intro: string;
  loading: string;
  loadFailed: string;
  retry: string;
  close: string;
  cancel: string;
  /** Checkbox of an order inside the dialog. */
  include: (orderNumber: string) => string;
  /** Radio: this number stays. */
  keepNumber: string;
  staysBadge: string;
  noPrice: string;
  pcs: (n: number) => string;
  noNotes: string;
  notesLabel: string;
  resultTitle: (orderNumber: string, lines: number) => string;
  totalMissing: (orderNumbers: string) => string;
  notesResult: string;
  afterInfo: string;
  cannot: string;
  confirm: string;
  merging: string;
  failed: string;
  changed: string;
  done: (orderNumber: string, count: number) => string;
  /** Why the orders cannot become one; `nums`: «#12322, #12323» ("" = all of them). */
  problems: Record<MergeProblemCode, (nums: string) => string>;

  /** Search by the number of an absorbed order. */
  searchMerged: (oldNumber: string, keptNumber: string) => string;
  /** Trash row of an absorbed order. */
  mergedInto: (orderNumber: string) => string;
  open: string;
  /** Answer to a write that reached an absorbed order. */
  orderGone: string;
  orderGoneTo: (orderNumber: string) => string;
  cannotRestore: string;
  cannotPurge: string;
  /** An edit form opened before the merge. */
  editStale: string;

  /** Order history. */
  historyKept: (orderNumbers: string) => string;
  historyAbsorbed: (orderNumber: string) => string;
  historyOrder: (orderNumber: string, lineCodes: string) => string;
  historyPrice: (from: string, to: string) => string;
  /** Small tag of an entry made while the order was still apart. */
  historyFrom: (orderNumber: string) => string;
}

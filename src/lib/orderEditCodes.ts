/**
 * Refusal codes of an order edit that both the server and the order form know
 * (the form shows them as plain texts, `formatLfAdminOrderSaveError`).
 */

/** The edit names a file the order no longer has: it was changed while the form was open. */
export const ORDER_FILES_CHANGED_CODE = "order_files_changed";

/** Somebody edited the order while the form was open (`orderEditGuard.ts`): the form asks what to do. */
export const ORDER_CHANGED_CODE = "order_changed";

/**
 * Who made that change. For the staff: `self` (another tab), `staff` / `dealer` /
 * `client` by name. For a dealer: `cabinet` (their own account) or `studio`,
 * without a name. `unknown`: the history has no entry of it.
 */
export type OrderChangedBy =
  | { who: "self" | "studio" | "cabinet" | "unknown" }
  | { who: "staff" | "dealer" | "client"; name?: string };

/** 409 body of {@link ORDER_CHANGED_CODE}. */
export interface OrderChangedBody {
  error: string;
  code: typeof ORDER_CHANGED_CODE;
  changedBy: OrderChangedBy;
  changedAt: string | null;
  /** Staff only: the order as it is now, for «save anyway». */
  version?: string;
  lineIds?: string[];
  fileIds?: string[];
}

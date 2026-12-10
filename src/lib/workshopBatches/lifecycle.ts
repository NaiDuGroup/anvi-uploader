/**
 * Server + client helper: derive the expiry timestamp for a workshop batch
 * layout based on its `createdAt`. Same rule as order files
 * ({@link orderFileExpiryFromUpload}: 180 days, 7 for files whose 7 days ran
 * out before the R2 rule was extended)
 * but keys off the DB row rather than the object key (our storage keys have
 * a nested `uploads/workshop-batches/` prefix, so {@link parseOrderFileUploadedAt}
 * cannot parse the timestamp — see plan for rationale).
 */
import {
  computeLifecycleStatus,
  orderFileExpiryFromUpload,
  type LifecycleStatus,
} from "@/lib/orderFileLifecycle";

/** The moment the R2 `uploads/` lifecycle rule will delete the object (`createdAt + 180 days`). */
export function workshopBatchExpiryAt(createdAt: Date): Date {
  return orderFileExpiryFromUpload(createdAt);
}

export function workshopBatchLifecycleStatus(
  createdAt: Date,
  now: Date = new Date(),
): LifecycleStatus {
  return computeLifecycleStatus(workshopBatchExpiryAt(createdAt), now);
}

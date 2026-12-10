import { describe, expect, it } from "vitest";
import {
  workshopBatchExpiryAt,
  workshopBatchLifecycleStatus,
} from "./lifecycle";
import { ORDER_FILE_LIFECYCLE_EXTENDED_AT } from "@/lib/orderFileLifecycle";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

describe("workshopBatchExpiryAt", () => {
  it("adds 180 days (6 months) to a createdAt after the rule was extended", () => {
    const createdAt = new Date(ORDER_FILE_LIFECYCLE_EXTENDED_AT.getTime() + 5 * ONE_DAY_MS);
    const expiry = workshopBatchExpiryAt(createdAt);
    expect(expiry.getTime() - createdAt.getTime()).toBe(180 * ONE_DAY_MS);
    expect(workshopBatchLifecycleStatus(createdAt, createdAt)).toEqual({ kind: "daysLeft", days: 180 });
  });

  it("adds exactly 7 days to a createdAt under the former 7-day rule", () => {
    const createdAt = new Date("2026-01-10T08:00:00Z");
    const expiry = workshopBatchExpiryAt(createdAt);
    expect(expiry.getTime() - createdAt.getTime()).toBe(7 * ONE_DAY_MS);
  });
});

describe("workshopBatchLifecycleStatus (former 7-day rule, January 2026)", () => {
  it("reports full days remaining at day 0", () => {
    const createdAt = new Date("2026-01-10T08:00:00Z");
    const now = new Date("2026-01-10T08:00:00Z");
    expect(workshopBatchLifecycleStatus(createdAt, now)).toEqual({
      kind: "daysLeft",
      days: 7,
    });
  });

  it("reports expiresToday when < 24h left", () => {
    const createdAt = new Date("2026-01-10T08:00:00Z");
    const now = new Date("2026-01-16T20:00:00Z"); // 12h from expiry
    expect(workshopBatchLifecycleStatus(createdAt, now)).toEqual({
      kind: "expiresToday",
    });
  });

  it("reports expired after the 7-day window", () => {
    const createdAt = new Date("2026-01-10T08:00:00Z");
    const now = new Date("2026-01-17T09:00:00Z"); // past expiry
    expect(workshopBatchLifecycleStatus(createdAt, now)).toEqual({
      kind: "expired",
    });
  });
});

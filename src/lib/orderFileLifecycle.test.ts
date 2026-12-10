import { describe, expect, it } from "vitest";
import {
  ORDER_FILE_LEGACY_LIFECYCLE_DAYS,
  ORDER_FILE_LIFECYCLE_DAYS,
  ORDER_FILE_LIFECYCLE_EXTENDED_AT,
  computeLifecycleStatus,
  oldestLiveUploadAt,
  orderFileExpiryFromUpload,
  parseOrderFileExpiryAt,
  parseOrderFileUploadedAt,
} from "./orderFileLifecycle";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;

describe("parseOrderFileUploadedAt", () => {
  it("returns null for empty input", () => {
    expect(parseOrderFileUploadedAt("")).toBeNull();
  });

  it("returns null for absolute http(s) URLs (external links)", () => {
    expect(parseOrderFileUploadedAt("https://drive.google.com/file/abc")).toBeNull();
    expect(parseOrderFileUploadedAt("http://example.com/x.pdf")).toBeNull();
  });

  it("returns null for catalog/company keys (different bucket, no lifecycle)", () => {
    expect(parseOrderFileUploadedAt("catalog/mugs/1701234567890-abc-photo.png")).toBeNull();
    expect(parseOrderFileUploadedAt("company/logo/1701234567890-abc-logo.png")).toBeNull();
  });

  it("returns null for «Библиотека макетов» keys (library/ never expires, no badge)", () => {
    expect(parseOrderFileUploadedAt("library/common/abcDEF1234-logo.pdf")).toBeNull();
    expect(parseOrderFileUploadedAt("library/3f1c2a9e-1b2c-4d5e-8f90-123456789abc/1701234567890-abcdefgh-logo.pdf")).toBeNull();
    expect(parseOrderFileExpiryAt("library/common/abcDEF1234-logo.pdf")).toBeNull();
    expect(parseOrderFileExpiryAt("designs/1701234567890-abcdefgh-render.png")).toBeNull();
  });

  it("returns null when the timestamp prefix is missing or malformed", () => {
    expect(parseOrderFileUploadedAt("uploads/no-timestamp-here.pdf")).toBeNull();
    expect(parseOrderFileUploadedAt("uploads/123-short-ts.pdf")).toBeNull();
    expect(parseOrderFileUploadedAt("uploads/")).toBeNull();
  });

  it("parses the leading 13-digit timestamp from a valid uploads key", () => {
    const result = parseOrderFileUploadedAt("uploads/1701234567890-abc12345-document.pdf");
    expect(result).toEqual(new Date(1701234567890));
  });

  it("tolerates an accidental leading slash on the key", () => {
    const result = parseOrderFileUploadedAt("/uploads/1701234567890-abc12345-doc.pdf");
    expect(result).toEqual(new Date(1701234567890));
  });
});

describe("parseOrderFileExpiryAt", () => {
  it("returns null when the key is not parseable", () => {
    expect(parseOrderFileExpiryAt("https://example.com/x")).toBeNull();
  });

  it("returns uploadedAt + ORDER_FILE_LIFECYCLE_DAYS for a valid key", () => {
    const uploadedAtMs = Date.parse("2027-01-15T09:30:00Z");
    const result = parseOrderFileExpiryAt(
      `uploads/${uploadedAtMs}-abc12345-document.pdf`,
    );
    expect(result).toEqual(
      new Date(uploadedAtMs + ORDER_FILE_LIFECYCLE_DAYS * ONE_DAY_MS),
    );
  });

  it("keeps the old 7 days for a file already gone before the rule was extended", () => {
    const uploadedAtMs = 1701234567890; // 2023
    expect(parseOrderFileExpiryAt(`uploads/${uploadedAtMs}-abc12345-document.pdf`)).toEqual(
      new Date(uploadedAtMs + ORDER_FILE_LEGACY_LIFECYCLE_DAYS * ONE_DAY_MS),
    );
  });
});

describe("orderFileExpiryFromUpload", () => {
  it("files are kept 6 months (180 days)", () => {
    expect(ORDER_FILE_LIFECYCLE_DAYS).toBe(180);
  });

  it("the R2 rule was extended on 2026-12-10 (~17:50 UTC, taken as 17:00)", () => {
    expect(ORDER_FILE_LIFECYCLE_EXTENDED_AT.toISOString()).toBe("2026-12-10T17:00:00.000Z");
    // Its 7 days ended that morning: already gone.
    const gone = new Date("2026-12-03T12:00:00Z");
    expect(orderFileExpiryFromUpload(gone)).toEqual(new Date("2026-12-10T12:00:00Z"));
    // Still there at the change: 180 days.
    const kept = new Date("2026-12-04T12:00:00Z");
    expect(orderFileExpiryFromUpload(kept)).toEqual(new Date(kept.getTime() + 180 * ONE_DAY_MS));
  });

  const ext = ORDER_FILE_LIFECYCLE_EXTENDED_AT.getTime();

  it("a file whose 7 days ran out before the extension expired after 7 days", () => {
    const uploaded = new Date(ext - 7 * ONE_DAY_MS - 1);
    expect(orderFileExpiryFromUpload(uploaded)).toEqual(new Date(uploaded.getTime() + 7 * ONE_DAY_MS));
    expect(computeLifecycleStatus(orderFileExpiryFromUpload(uploaded), new Date(ext + ONE_DAY_MS))).toEqual({ kind: "expired" });
  });

  it("a file still alive when the rule was extended gets 180 days", () => {
    const uploaded = new Date(ext - 3 * ONE_DAY_MS);
    expect(orderFileExpiryFromUpload(uploaded)).toEqual(new Date(uploaded.getTime() + 180 * ONE_DAY_MS));
  });

  it("a file uploaded after the extension gets 180 days", () => {
    const uploaded = new Date(ext + 10 * ONE_DAY_MS);
    const expiry = orderFileExpiryFromUpload(uploaded);
    expect(expiry).toEqual(new Date(uploaded.getTime() + 180 * ONE_DAY_MS));
    expect(computeLifecycleStatus(expiry, new Date(uploaded.getTime() + 179 * ONE_DAY_MS + ONE_HOUR_MS))).toEqual({
      kind: "expiresToday",
    });
    expect(computeLifecycleStatus(expiry, new Date(uploaded.getTime() + 30 * ONE_DAY_MS))).toEqual({
      kind: "daysLeft",
      days: 150,
    });
  });
});

describe("oldestLiveUploadAt", () => {
  const ext = ORDER_FILE_LIFECYCLE_EXTENDED_AT.getTime();

  it("before the extension: the last 7 days", () => {
    const now = new Date(ext - 30 * ONE_DAY_MS);
    expect(oldestLiveUploadAt(now)).toEqual(new Date(now.getTime() - 7 * ONE_DAY_MS));
  });

  it("soon after the extension: back to 7 days before it, not 180 days", () => {
    const now = new Date(ext + 20 * ONE_DAY_MS);
    expect(oldestLiveUploadAt(now)).toEqual(new Date(ext - 7 * ONE_DAY_MS));
  });

  it("half a year later: the last 180 days", () => {
    const now = new Date(ext + 400 * ONE_DAY_MS);
    expect(oldestLiveUploadAt(now)).toEqual(new Date(now.getTime() - 180 * ONE_DAY_MS));
  });

  it("matches orderFileExpiryFromUpload at the boundary", () => {
    const now = new Date(ext + 20 * ONE_DAY_MS);
    const oldest = oldestLiveUploadAt(now);
    expect(orderFileExpiryFromUpload(oldest).getTime()).toBeGreaterThan(now.getTime());
    expect(orderFileExpiryFromUpload(new Date(oldest.getTime() - 1)).getTime()).toBeLessThanOrEqual(now.getTime());
  });
});

describe("computeLifecycleStatus", () => {
  it("reports 'expired' when the expiry is in the past", () => {
    const now = new Date("2026-01-10T12:00:00Z");
    const expiry = new Date("2026-01-10T11:59:59Z");
    expect(computeLifecycleStatus(expiry, now)).toEqual({ kind: "expired" });
  });

  it("reports 'expired' exactly at expiry (msLeft === 0)", () => {
    const now = new Date("2026-01-10T12:00:00Z");
    expect(computeLifecycleStatus(now, now)).toEqual({ kind: "expired" });
  });

  it("reports 'expiresToday' when less than 24 hours remain", () => {
    const now = new Date("2026-01-10T12:00:00Z");
    const expiry = new Date(now.getTime() + 12 * ONE_HOUR_MS);
    expect(computeLifecycleStatus(expiry, now)).toEqual({ kind: "expiresToday" });
  });

  it("reports 'expiresToday' at exactly 1 second under 24 hours", () => {
    const now = new Date("2026-01-10T12:00:00Z");
    const expiry = new Date(now.getTime() + 24 * ONE_HOUR_MS - 1000);
    expect(computeLifecycleStatus(expiry, now)).toEqual({ kind: "expiresToday" });
  });

  it("reports 1 day left at exactly 24 hours remaining", () => {
    const now = new Date("2026-01-10T12:00:00Z");
    const expiry = new Date(now.getTime() + 24 * ONE_HOUR_MS);
    expect(computeLifecycleStatus(expiry, now)).toEqual({ kind: "daysLeft", days: 1 });
  });

  it("rounds DOWN to full days (never optimistic)", () => {
    const now = new Date("2026-01-10T12:00:00Z");
    const expiry = new Date(now.getTime() + (5 * ONE_DAY_MS + 23 * ONE_HOUR_MS));
    expect(computeLifecycleStatus(expiry, now)).toEqual({ kind: "daysLeft", days: 5 });
  });

  it("reports the full lifecycle window immediately after upload", () => {
    const now = new Date("2026-01-10T12:00:00Z");
    const expiry = new Date(now.getTime() + ORDER_FILE_LIFECYCLE_DAYS * ONE_DAY_MS);
    expect(computeLifecycleStatus(expiry, now)).toEqual({
      kind: "daysLeft",
      days: ORDER_FILE_LIFECYCLE_DAYS,
    });
  });
});

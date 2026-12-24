import { describe, expect, it } from "vitest";
import {
  chisinauDay,
  cleanJobError,
  formatChisinauShort,
  formatJobFailedAlert,
  formatStaleJobsAlert,
  isJobKey,
  isStale,
  staleJobsToAlert,
} from "./jobStatus";
import { describeJob, freshnessLabels } from "./freshnessLabels";

const H = 3_600_000;

describe("staleness (26 h)", () => {
  const now = new Date("2026-12-25T10:00:00Z");
  it("fresh up to 26 hours, stale after", () => {
    expect(isStale(new Date(now.getTime() - 25 * H).toISOString(), now)).toBe(false);
    expect(isStale(new Date(now.getTime() - 26 * H).toISOString(), now)).toBe(false);
    expect(isStale(new Date(now.getTime() - 26 * H - 1000).toISOString(), now)).toBe(true);
    expect(isStale(new Date(now.getTime() - 26 * H - 1000), now)).toBe(true);
  });
  it("never run or garbage = stale", () => {
    expect(isStale(null, now)).toBe(true);
    expect(isStale("not a date", now)).toBe(true);
  });
  it("job keys", () => {
    expect(isJobKey("efactura_sales")).toBe(true);
    expect(isJobKey("maib_statements")).toBe(true);
    expect(isJobKey("bank_api_import")).toBe(false);
  });
});

describe("Chișinău display", () => {
  it("winter UTC+2, summer UTC+3", () => {
    expect(formatChisinauShort("2026-12-25T04:02:00Z")).toBe("25.12 06:02");
    expect(formatChisinauShort("2026-07-10T04:02:00Z")).toBe("10.07 07:02");
    // 22:30 UTC on 24.12 is already 25.12 in Chișinău.
    expect(formatChisinauShort("2026-12-24T22:30:00Z")).toBe("25.12 00:30");
    expect(formatChisinauShort("bad")).toBe("—");
  });
  it("calendar day", () => {
    expect(chisinauDay(new Date("2026-12-24T21:59:00Z"))).toBe("2026-12-24");
    expect(chisinauDay(new Date("2026-12-24T22:00:00Z"))).toBe("2026-12-25");
  });
});

describe("watchdog dedupe", () => {
  const now = new Date("2026-12-25T11:00:00Z"); // 13:00 in Chișinău
  const old = "2026-12-20T04:00:00Z";
  const fresh = "2026-12-25T04:00:00Z";
  const statuses = [
    { job: "efactura_sales" as const, lastOkAt: old },
    { job: "efactura_purchases" as const, lastOkAt: fresh },
    { job: "maib_statements" as const, lastOkAt: null },
  ];
  it("alerts stale jobs not alerted today", () => {
    expect(staleJobsToAlert(statuses, {}, now)).toEqual([
      { job: "efactura_sales", lastOkAt: old },
      { job: "maib_statements", lastOkAt: null },
    ]);
  });
  it("one alert per job per Chișinău day", () => {
    // Alerted at 00:30 Chișinău today (22:30 UTC yesterday) → not again today.
    const alerted = { efactura_sales: "2026-12-24T22:30:00Z", maib_statements: new Date("2026-12-24T21:30:00Z") };
    expect(staleJobsToAlert(statuses, alerted, now)).toEqual([{ job: "maib_statements", lastOkAt: null }]);
    // Next day: alert again (and purchases are 31 h old by then).
    expect(staleJobsToAlert(statuses, alerted, new Date("2026-12-26T11:00:00Z")).map((s) => s.job)).toEqual([
      "efactura_sales",
      "efactura_purchases",
      "maib_statements",
    ]);
  });
  it("fresh jobs are never alerted", () => {
    expect(staleJobsToAlert([{ job: "efactura_purchases", lastOkAt: fresh }], {}, now)).toEqual([]);
  });
});

describe("alert texts", () => {
  it("failed run (Russian, escaped)", () => {
    expect(formatJobFailedAlert("efactura_sales", "SFS <500>")).toBe(
      "⚠️ Ночная загрузка e-Factura (продажи) не прошла: SFS &lt;500&gt;. Данные в бухгалтерии устаревают.",
    );
    expect(formatJobFailedAlert("maib_statements", "x")).toContain("Ночная загрузка выписки maib не прошла");
  });
  it("stale list", () => {
    const text = formatStaleJobsAlert([
      { job: "efactura_sales", lastOkAt: "2026-12-20T04:02:00Z" },
      { job: "maib_statements", lastOkAt: null },
    ]);
    expect(text).toContain("e-Factura продажи: не обновлялось с 20.12 06:02");
    expect(text).toContain("Банк maib: ещё ни разу не загружалось");
  });
});

describe("cleanJobError", () => {
  it("strips secrets, one line, max 300", () => {
    const e = new Error(
      "fetch failed\nAuthorization: Bearer abc.def-123 at postgresql://user:pa55@db.host/x password=hunter2 https://api.telegram.org/bot123:AAbb_cc/sendMessage",
    );
    const t = cleanJobError(e);
    expect(t).not.toMatch(/abc\.def|pa55|hunter2|AAbb_cc/);
    expect(t).not.toContain("\n");
    expect(t).toContain("Bearer ***");
    expect(cleanJobError("x".repeat(500))).toHaveLength(300);
    expect(cleanJobError("")).toBe("неизвестная ошибка");
    expect(cleanJobError({ code: 1 })).toBe('{"code":1}');
  });
});

describe("«Данные обновлены» items", () => {
  const L = freshnessLabels("ru");
  const now = new Date("2026-12-25T10:00:00Z");
  const base = { job: "efactura_sales" as const, lastOkSkipped: null, lastRunAt: null, lastRunOk: null, lastError: null };
  it("fresh", () => {
    expect(describeJob({ ...base, lastOkAt: "2026-12-25T04:02:00Z", lastRunAt: "2026-12-25T04:02:00Z", lastRunOk: true }, L, now)).toEqual({
      text: "e-Factura продажи · 25.12 06:02",
      tone: "ok",
      title: undefined,
    });
  });
  it("stale, with the last error in the tooltip", () => {
    const d = describeJob(
      { ...base, lastOkAt: "2026-12-20T04:02:00Z", lastRunAt: "2026-12-25T04:00:00Z", lastRunOk: false, lastError: "SFS HTML 500" },
      L,
      now,
    );
    expect(d).toEqual({
      text: "e-Factura продажи · не обновлялось с 20.12 06:02",
      tone: "stale",
      title: "Последняя попытка 25.12 06:00 не прошла: SFS HTML 500",
    });
  });
  it("fresh but the newest run failed: tooltip only", () => {
    const d = describeJob(
      { ...base, lastOkAt: "2026-12-25T04:02:00Z", lastRunAt: "2026-12-25T08:00:00Z", lastRunOk: false, lastError: "timeout" },
      L,
      now,
    );
    expect(d.tone).toBe("ok");
    expect(d.title).toBe("Последняя попытка 25.12 10:00 не прошла: timeout");
  });
  it("never loaded / switched off", () => {
    expect(describeJob({ ...base, lastOkAt: null }, L, now)).toMatchObject({ text: "e-Factura продажи · ещё не загружалось", tone: "stale" });
    expect(
      describeJob({ ...base, job: "maib_statements", lastOkAt: "2026-12-25T05:00:00Z", lastOkSkipped: "maib_api_auto_import_off" }, L, now),
    ).toMatchObject({ text: "Банк maib · автозагрузка выключена", tone: "off" });
  });
  it("ro / en labels exist for every job", () => {
    for (const loc of ["ro", "en"]) {
      const l = freshnessLabels(loc);
      expect(Object.keys(l.jobs).sort()).toEqual(["efactura_purchases", "efactura_sales", "maib_statements"]);
    }
    expect(freshnessLabels("xx")).toBe(L);
  });
});

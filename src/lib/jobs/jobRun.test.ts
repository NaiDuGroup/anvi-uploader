import { beforeEach, describe, expect, it, vi } from "vitest";

/** In-memory «Журнал» rows + the two fallback aggregates. */
const db = vi.hoisted(() => {
  type Row = { id: string; at: Date; action: string; entityType: string | null; entityId: string | null; details: Record<string, unknown> | null };
  const state = { rows: [] as Row[], fiscalMax: null as Date | null, purchaseMax: null as Date | null };
  let seq = 0;
  const matches = (r: Row, where: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(where)) {
      if (k === "details") {
        const f = v as { path: string[]; equals: unknown };
        if ((r.details ?? {})[f.path[0]!] !== f.equals) return false;
      } else if ((r as unknown as Record<string, unknown>)[k] !== v) return false;
    }
    return true;
  };
  return {
    state,
    reset() {
      state.rows = [];
      state.fiscalMax = null;
      state.purchaseMax = null;
      seq = 0;
    },
    add(r: Omit<Row, "id">) {
      state.rows.push({ ...r, id: `r${++seq}` });
    },
    prisma: {
      reconciliationAuditLog: {
        findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          const hits = state.rows.filter((r) => matches(r, where)).sort((a, b) => b.at.getTime() - a.at.getTime());
          return hits[0] ?? null;
        }),
        createMany: vi.fn(async ({ data }: { data: Array<Omit<Row, "id" | "at">> }) => {
          for (const d of data) state.rows.push({ ...d, id: `r${++seq}`, at: new Date() });
          return { count: data.length };
        }),
      },
      fiscalInvoice: { aggregate: vi.fn(async () => ({ _max: { lastSyncedAt: state.fiscalMax } })) },
      purchaseInvoice: { aggregate: vi.fn(async () => ({ _max: { lastSyncedAt: state.purchaseMax } })) },
    },
  };
});
vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }));
const tg = vi.hoisted(() => ({ sendTelegram: vi.fn(async () => ({ status: "logged" })) }));
vi.mock("@/lib/notify/telegram", () => tg);

import { getJobStatus, getJobStatuses, runJobsWatchdog, trackJob } from "./jobRun";

const jobRuns = () => db.state.rows.filter((r) => r.action === "job_run");

beforeEach(() => {
  db.reset();
  tg.sendTelegram.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("trackJob", () => {
  it("ok run: one job_run row with the summary, no alert", async () => {
    let t = 1000;
    const out = await trackJob("efactura_sales", async () => ({ value: 42, summary: "сохранено: 13" }), { now: () => (t += 500) });
    expect(out).toEqual({ ok: true, value: 42, durationMs: 500 });
    expect(jobRuns()).toHaveLength(1);
    expect(jobRuns()[0]).toMatchObject({
      entityType: "job",
      entityId: "efactura_sales",
      details: { job: "efactura_sales", ok: true, summary: "сохранено: 13", error: null, skipped: null, slot: "main", durationMs: 500 },
    });
    expect(tg.sendTelegram).not.toHaveBeenCalled();
  });

  it("skipped run counts as ok with «skipped: …»", async () => {
    await trackJob("maib_statements", async () => ({ value: null, skipped: "maib_api_auto_import_off" }), { slot: "retry" });
    expect(jobRuns()[0]!.details).toMatchObject({ ok: true, summary: "skipped: maib_api_auto_import_off", skipped: "maib_api_auto_import_off", slot: "retry" });
  });

  it("failed run: recorded, staff alerted in Russian, never throws, no secrets", async () => {
    const out = await trackJob("efactura_purchases", async () => {
      throw new Error("SFS answered HTML 500 password=hunter2");
    });
    expect(out.ok).toBe(false);
    expect(jobRuns()[0]!.details).toMatchObject({ ok: false, error: "SFS answered HTML 500 password=***" });
    expect(tg.sendTelegram).toHaveBeenCalledTimes(1);
    expect((tg.sendTelegram.mock.calls[0] as unknown[])[0]).toBe(
      "⚠️ Ночная загрузка e-Factura (закупки) не прошла: SFS answered HTML 500 password=***. Данные в бухгалтерии устаревают.",
    );
  });

  it("custom error text (MAIB) and a failing notifier do not break the run", async () => {
    const notify = vi.fn(async () => {
      throw new Error("network");
    });
    const out = await trackJob(
      "maib_statements",
      async () => {
        throw new Error("raw");
      },
      { notify, errorText: () => "Банк не ответил, попробуйте позже" },
    );
    expect(out).toMatchObject({ ok: false, error: "Банк не ответил, попробуйте позже" });
    expect(notify).toHaveBeenCalledTimes(1);
  });
});

describe("job status", () => {
  it("newest ok vs newest run; error of a failed newest run", async () => {
    db.add({ at: new Date("2026-12-24T04:02:00Z"), action: "job_run", entityType: "job", entityId: "efactura_sales", details: { ok: true } });
    db.add({ at: new Date("2026-12-25T04:00:00Z"), action: "job_run", entityType: "job", entityId: "efactura_sales", details: { ok: false, error: "SFS 500" } });
    expect(await getJobStatus("efactura_sales")).toEqual({
      job: "efactura_sales",
      lastOkAt: "2026-12-24T04:02:00.000Z",
      lastOkSkipped: null,
      lastRunAt: "2026-12-25T04:00:00.000Z",
      lastRunOk: false,
      lastError: "SFS 500",
    });
  });

  it("no runs yet: falls back to the newest synced invoice; bank to the newest ok bank import", async () => {
    db.state.fiscalMax = new Date("2026-12-20T04:00:00Z");
    db.add({ at: new Date("2026-12-23T08:00:00Z"), action: "bank_api_import", entityType: null, entityId: null, details: { ok: true } });
    db.add({ at: new Date("2026-12-24T08:00:00Z"), action: "bank_api_import", entityType: null, entityId: null, details: { ok: false } });
    const [sales, purchases, bank] = await getJobStatuses();
    expect(sales).toMatchObject({ lastOkAt: "2026-12-20T04:00:00.000Z", lastRunAt: null, lastRunOk: null });
    expect(purchases).toMatchObject({ lastOkAt: null });
    expect(bank).toMatchObject({ lastOkAt: "2026-12-23T08:00:00.000Z" });
  });

  it("a newer manual bank import beats a skipped cron run", async () => {
    db.add({ at: new Date("2026-12-24T05:00:00Z"), action: "job_run", entityType: "job", entityId: "maib_statements", details: { ok: true, skipped: "maib_api_auto_import_off" } });
    expect(await getJobStatus("maib_statements")).toMatchObject({ lastOkSkipped: "maib_api_auto_import_off" });
    db.add({ at: new Date("2026-12-24T09:00:00Z"), action: "bank_api_import", entityType: null, entityId: null, details: { ok: true } });
    expect(await getJobStatus("maib_statements")).toMatchObject({ lastOkAt: "2026-12-24T09:00:00.000Z", lastOkSkipped: null });
  });
});

describe("watchdog", () => {
  const now = new Date("2026-12-25T11:00:00Z");
  it("one alert listing stale jobs, then nothing more that day", async () => {
    db.add({ at: new Date("2026-12-25T04:00:00Z"), action: "job_run", entityType: "job", entityId: "efactura_sales", details: { ok: true } });
    db.add({ at: new Date("2026-12-19T05:30:00Z"), action: "job_run", entityType: "job", entityId: "efactura_purchases", details: { ok: true } });
    db.add({ at: new Date("2026-12-25T05:00:00Z"), action: "job_run", entityType: "job", entityId: "maib_statements", details: { ok: false, error: "x" } });

    const first = await runJobsWatchdog({ now });
    expect(first).toEqual({ stale: ["efactura_purchases", "maib_statements"], alerted: ["efactura_purchases", "maib_statements"] });
    expect(tg.sendTelegram).toHaveBeenCalledTimes(1);
    const text = String((tg.sendTelegram.mock.calls[0] as unknown[])[0]);
    expect(text).toContain("e-Factura закупки: не обновлялось с 19.12 07:30");
    expect(text).toContain("Банк maib: ещё ни разу не загружалось");
    expect(text).not.toContain("e-Factura продажи");
    expect(db.state.rows.filter((r) => r.action === "job_stale_alert").map((r) => r.entityId)).toEqual([
      "efactura_purchases",
      "maib_statements",
    ]);

    // The alert rows are stamped «now» by the fake DB: run again the same day → no second alert.
    const again = await runJobsWatchdog({ now: new Date() });
    expect(again.alerted).toEqual([]);
    expect(tg.sendTelegram).toHaveBeenCalledTimes(1);
  });

  it("all fresh: no alert", async () => {
    for (const job of ["efactura_sales", "efactura_purchases", "maib_statements"]) {
      db.add({ at: new Date("2026-12-25T05:00:00Z"), action: "job_run", entityType: "job", entityId: job, details: { ok: true } });
    }
    expect(await runJobsWatchdog({ now })).toEqual({ stale: [], alerted: [] });
    expect(tg.sendTelegram).not.toHaveBeenCalled();
  });
});

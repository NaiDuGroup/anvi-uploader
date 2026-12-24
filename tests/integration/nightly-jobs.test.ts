/**
 * Nightly data jobs: every cron run lands in the «Журнал» as `job_run`, the
 * «Данные обновлены» strip reads it (accountant too), and the watchdog alerts
 * at most once per job per day.
 *
 * Only crons that stay offline on a test server are called: the MAIB pull is
 * skipped without API keys (never set on test servers) and the watchdog talks
 * to Telegram only when it is configured (it is not on test servers). The
 * e-Factura crons are NOT called here: with EFACTURA_MODE=live they would
 * reach the real SFS.
 */
import { describe, it, expect, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { baseUrl, login, TEST_ADMIN, TEST_SUPERADMIN } from "./helpers";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);
const TEST_ACCOUNTANT = { name: "e2e-accountant@anvi.test", password: "testpass123" };
const cronHeaders = (): Record<string, string> =>
  process.env.CRON_SECRET ? { Authorization: `Bearer ${process.env.CRON_SECRET}` } : {};

describe.skipIf(!shouldRun)("integration: nightly data jobs", () => {
  const startedAt = new Date();

  afterAll(async () => {
    await prisma.reconciliationAuditLog.deleteMany({
      where: { action: { in: ["job_run", "job_stale_alert"] }, at: { gte: startedAt } },
    });
  });

  it("MAIB cron without keys: a skipped run is recorded as ok", async () => {
    const res = await fetch(`${baseUrl()}/api/cron/maib-statements`, { headers: cronHeaders() });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, skipped: "maib_api_not_configured" });

    const row = await prisma.reconciliationAuditLog.findFirst({
      where: { action: "job_run", entityId: "maib_statements", at: { gte: startedAt } },
      orderBy: { at: "desc" },
    });
    expect(row).toMatchObject({ entityType: "job", userId: null });
    expect(row?.details).toMatchObject({
      job: "maib_statements",
      ok: true,
      skipped: "maib_api_not_configured",
      summary: "skipped: maib_api_not_configured",
      slot: "main",
    });
  });

  it("«Данные обновлены»: super admin and accountant read it, a studio admin cannot", async () => {
    const url = `${baseUrl()}/api/admin/bookkeeping/data-freshness`;
    const superCookie = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
    const accountantCookie = (await login(TEST_ACCOUNTANT.name, TEST_ACCOUNTANT.password)).cookie;
    const adminCookie = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;

    for (const cookie of [superCookie, accountantCookie]) {
      const res = await fetch(url, { headers: { Cookie: cookie } });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { jobs: Array<{ job: string; lastOkAt: string | null; lastRunAt: string | null }> };
      expect(body.jobs.map((j) => j.job)).toEqual(["efactura_sales", "efactura_purchases", "maib_statements"]);
      const bank = body.jobs[2]!;
      expect(bank.lastRunAt).not.toBeNull();
      expect(Date.parse(bank.lastOkAt!)).toBeGreaterThanOrEqual(startedAt.getTime() - 1000);
    }
    expect((await fetch(url, { headers: { Cookie: adminCookie } })).status).toBe(403);
    expect((await fetch(url)).status).toBe(401);
  });

  it("watchdog: a second run the same day sends no new alert", async () => {
    const first = await fetch(`${baseUrl()}/api/cron/jobs-watchdog`, { headers: cronHeaders() });
    expect(first.status).toBe(200);
    const a = (await first.json()) as { ok: boolean; stale: string[]; alerted: string[] };
    expect(a.ok).toBe(true);
    expect(a.stale).not.toContain("maib_statements"); // just ran (skipped = ok)

    const second = await fetch(`${baseUrl()}/api/cron/jobs-watchdog`, { headers: cronHeaders() });
    const b = (await second.json()) as { stale: string[]; alerted: string[] };
    expect(b.stale).toEqual(a.stale);
    expect(b.alerted).toEqual([]);
    const alerts = await prisma.reconciliationAuditLog.count({ where: { action: "job_stale_alert", at: { gte: startedAt } } });
    expect(alerts).toBe(a.alerted.length);
  });
});

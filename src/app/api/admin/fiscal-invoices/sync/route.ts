import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/roles";
import {
  runPostIngestEnrichment,
  syncFiscalInvoices,
} from "@/lib/efactura/sync";
import { isEFacturaLive } from "@/lib/efactura";
import { salesSummary } from "@/lib/jobs/cronJobs";
import { trackJob } from "@/lib/jobs/jobRun";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Manual e-Factura pull triggered from the admin UI. Recorded as a «manual»
 * `job_run`, so the «Данные обновлены» strip counts it. The person sees a
 * failure on screen, so no Telegram alert is sent.
 */
export async function POST() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isSuperAdmin(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const live = isEFacturaLive();
  const run = await trackJob(
    "efactura_sales",
    async () => {
      const result = await syncFiscalInvoices();
      // Larger chunk after Search discover — amounts come from XML enrich.
      const enrichment = await runPostIngestEnrichment({ enrichLimit: 80 });
      return {
        value: { live, result, enrichment },
        summary: salesSummary({
          fetched: result.fetched,
          searchedListed: result.searchedListed,
          archivedListed: result.archivedListed,
          archivedCreated: result.archivedCreated,
          statusUpdated: result.statusUpdated,
          enrichProcessed: enrichment.enrichProcessed,
          enrichRemaining: enrichment.enrichRemaining,
          matched: null,
          stoppedByTime: result.stoppedByTime,
          failedLists: result.failedLists,
        }),
        skipped: live ? null : "efactura_mock",
      };
    },
    { slot: "manual", notify: async () => undefined },
  );
  if (!run.ok) return NextResponse.json({ error: run.error }, { status: 500 });
  return NextResponse.json(run.value);
}

import type { NextRequest } from "next/server";
import { handleEfacturaSalesCron } from "@/lib/jobs/cronJobs";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Daily e-Factura sales sync (Vercel cron, 04:00 UTC): invoices → enrich →
 * auto-match. Every run is recorded in the «Журнал» (`job_run`); a failure
 * alerts the staff Telegram chat. `/api/cron/efactura-sync-retry` repeats it
 * later in the day. Vercel Cron invokes GET; POST stays for manual runs.
 */
export async function POST(request: NextRequest) {
  return handleEfacturaSalesCron(request, "main");
}

export { POST as GET };

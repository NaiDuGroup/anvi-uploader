import type { NextRequest } from "next/server";
import { handleEfacturaPurchasesCron } from "@/lib/jobs/cronJobs";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Incoming supplier invoices (we are the buyer), Vercel cron 05:30 UTC: import
 * new e-Factura invoices and auto-post lines covered by trusted supplier
 * mappings. Recorded as `job_run`; a failure alerts the staff chat.
 */
export async function POST(request: NextRequest) {
  return handleEfacturaPurchasesCron(request, "main");
}

export { POST as GET };

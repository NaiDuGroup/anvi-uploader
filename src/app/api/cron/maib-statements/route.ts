import type { NextRequest } from "next/server";
import { handleMaibStatementsCron } from "@/lib/jobs/cronJobs";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Daily MAIB statement pull (Vercel cron, 05:00 UTC; on weekdays also 11:00 and
 * 16:00 UTC through maib-statements-midday / -evening): the last 7 days through
 * today, read only. Does nothing until the keys are set AND
 * MAIB_API_AUTO_IMPORT=1. Recorded as `job_run` (skips too); a failure alerts
 * the staff chat. Vercel Cron invokes GET; POST stays for manual runs.
 */
export async function POST(request: NextRequest) {
  return handleMaibStatementsCron(request);
}

export { POST as GET };

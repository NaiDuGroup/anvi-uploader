import type { NextRequest } from "next/server";
import { handleJobsWatchdogCron } from "@/lib/jobs/cronJobs";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Daily watchdog (Vercel cron, 11:00 UTC, after the retry slots): one Telegram
 * alert listing nightly data jobs with no successful run for more than 26 h,
 * at most once per job per day.
 */
export async function POST(request: NextRequest) {
  return handleJobsWatchdogCron(request);
}

export { POST as GET };

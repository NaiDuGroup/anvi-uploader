import type { NextRequest } from "next/server";
import { handleMaibStatementsCron } from "@/lib/jobs/cronJobs";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Extra weekday MAIB statement pull (16:00 UTC = 18:00 Chișinău in winter, Mon–Fri): the same idempotent
 * run as the 05:00 one, so payments of the day reach the debt book the same day.
 * A separate cron entry that fires once a day (Vercel Hobby allows no more per entry).
 */
export async function POST(request: NextRequest) {
  return handleMaibStatementsCron(request, "evening");
}

export { POST as GET };

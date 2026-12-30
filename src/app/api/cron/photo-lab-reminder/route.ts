import { NextResponse, type NextRequest } from "next/server";
import { cronUnauthorized } from "@/lib/jobs/cronJobs";
import { remindAboutLabQueue } from "@/lib/photoLab/reminder";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Vercel cron at 14:00 and 15:00 UTC: whichever is 17:00 in Chisinau reminds the staff chat. */
export async function POST(request: NextRequest) {
  const denied = cronUnauthorized(request);
  if (denied) return denied;
  return NextResponse.json({ result: await remindAboutLabQueue() });
}

export { POST as GET };

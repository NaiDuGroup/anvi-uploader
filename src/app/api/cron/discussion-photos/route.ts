import { NextRequest, NextResponse } from "next/server";
import { sweepDiscussionOrphans } from "@/lib/discussions/photosServer";

/**
 * Daily: chat photos uploaded but never sent (older than a day) and stray
 * objects under `discussions/` with no row. Batch-limited; logs the counts.
 */
export async function POST(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await sweepDiscussionOrphans();
    console.log("[cron discussion-photos]", JSON.stringify(result));
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("Discussion photo cleanup failed:", error);
    return NextResponse.json({ error: "Discussion photo cleanup failed" }, { status: 500 });
  }
}

/** Vercel Cron invokes routes with GET; POST stays for manual runs. */
export { POST as GET };

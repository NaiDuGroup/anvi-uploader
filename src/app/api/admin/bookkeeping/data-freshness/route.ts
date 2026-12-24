import { NextResponse } from "next/server";
import { requireBookkeepingReader } from "@/lib/settlements/guard";
import { getJobStatuses, type DataFreshnessResponse } from "@/lib/jobs/jobRun";

export const runtime = "nodejs";

/** «Данные обновлены» strip of every «Бухгалтерия» tab: newest successful nightly run per job. Super admin + accountant. */
export async function GET() {
  const g = await requireBookkeepingReader();
  if ("response" in g) return g.response;
  try {
    const body: DataFreshnessResponse = { jobs: await getJobStatuses() };
    return NextResponse.json(body);
  } catch (error) {
    console.error("GET /api/admin/bookkeeping/data-freshness:", error);
    return NextResponse.json({ error: "Failed to load" }, { status: 500 });
  }
}

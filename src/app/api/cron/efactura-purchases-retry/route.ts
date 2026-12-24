import type { NextRequest } from "next/server";
import { handleEfacturaPurchasesCron } from "@/lib/jobs/cronJobs";

export const runtime = "nodejs";
export const maxDuration = 300;

/** Second daily slot of the supplier invoice sync (10:30 UTC): the same idempotent run. */
export async function POST(request: NextRequest) {
  return handleEfacturaPurchasesCron(request, "retry");
}

export { POST as GET };

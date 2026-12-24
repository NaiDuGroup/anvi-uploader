import type { NextRequest } from "next/server";
import { handleEfacturaSalesCron } from "@/lib/jobs/cronJobs";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Second daily slot of the e-Factura sales sync (10:00 UTC): the same
 * idempotent run, so a failed or missed night run heals the same morning.
 */
export async function POST(request: NextRequest) {
  return handleEfacturaSalesCron(request, "retry");
}

export { POST as GET };

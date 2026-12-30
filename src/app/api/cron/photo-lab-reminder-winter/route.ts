import type { NextRequest } from "next/server";
import { POST as run } from "../photo-lab-reminder/route";

export const runtime = "nodejs";
export const maxDuration = 60;

/** The winter-time slot (15:00 UTC) of the same reminder. */
export async function POST(request: NextRequest) {
  return run(request);
}

export { POST as GET };

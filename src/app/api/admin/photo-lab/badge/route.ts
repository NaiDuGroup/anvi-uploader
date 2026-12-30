import { NextResponse } from "next/server";
import { labErrorResponse, labUser } from "@/lib/photoLab/labApi";
import { labCutoffState } from "@/lib/photoLab/labDates";
import { labQueueCounts } from "@/lib/photoLab/labPageData";

/** Photos waiting for a shipment: the menu badge and the 17:00 reminder on every admin page. */
export async function GET() {
  const auth = await labUser("lab");
  if ("response" in auth) return auth.response;
  try {
    return NextResponse.json({ ...(await labQueueCounts()), cutoff: labCutoffState(new Date()) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return labErrorResponse(error, "badge");
  }
}

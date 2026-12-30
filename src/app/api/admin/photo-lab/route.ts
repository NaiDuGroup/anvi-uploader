import { NextResponse } from "next/server";
import { labErrorResponse, labUser } from "@/lib/photoLab/labApi";
import { fetchLabPage } from "@/lib/photoLab/labPageData";

/** The queue, the shipments and their state. */
export async function GET() {
  const auth = await labUser("lab");
  if ("response" in auth) return auth.response;
  try {
    return NextResponse.json(await fetchLabPage(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return labErrorResponse(error, "page");
  }
}

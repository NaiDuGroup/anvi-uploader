import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { LinesNeedLayoutError, LinesOutstandingError } from "@/lib/orderLineStatusUpdate";
import { PriceRequiredError, priceRequiredBody } from "@/lib/orderPriceGuard";
import { canUsePhotoLab, isAdmin } from "@/lib/roles";
import { PlaceError } from "./orderPlaces";
import { LabError } from "./shipments";

type SessionUser = NonNullable<Awaited<ReturnType<typeof getSessionUser>>>;

/** `lab`: send and receive shipments; `staff`: hand an order over, choose a line's place. */
export async function labUser(access: "lab" | "staff"): Promise<{ user: SessionUser } | { response: NextResponse }> {
  const user = await getSessionUser();
  if (!user) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!(access === "lab" ? canUsePhotoLab(user.role) : isAdmin(user.role))) {
    return { response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { user };
}

export const invalid = (): NextResponse => NextResponse.json({ error: "Validation failed" }, { status: 400 });

export function labErrorResponse(error: unknown, where: string): NextResponse {
  if (error instanceof LabError) {
    return NextResponse.json({ error: error.code, ...(error.detail ? { detail: error.detail } : {}) }, { status: error.httpStatus });
  }
  if (error instanceof PlaceError) return NextResponse.json({ error: error.code }, { status: error.httpStatus });
  if (error instanceof PriceRequiredError) return NextResponse.json(priceRequiredBody(error.orderIds), { status: 409 });
  if (error instanceof LinesNeedLayoutError) return NextResponse.json({ error: "lines_need_layout", lines: error.lineCodes }, { status: 409 });
  if (error instanceof LinesOutstandingError) return NextResponse.json({ error: "lines_at_lab", lines: error.lineCodes }, { status: 409 });
  console.error(`[photo-lab] ${where}:`, error);
  return NextResponse.json({ error: "failed" }, { status: 500 });
}

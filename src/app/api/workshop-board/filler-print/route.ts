import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { confirmFillerPrint } from "@/lib/lfFillers/fillerPrint";

export const runtime = "nodejs";

const bodySchema = z.object({
  printId: z.string().uuid(),
  materialLabel: z.string().min(1).max(200),
  orderLineIds: z.array(z.string().min(1).max(100)).min(1).max(500),
  tileIds: z.array(z.string().min(1).max(200)).min(1).max(5000),
  items: z.array(z.object({ designId: z.string().uuid(), pieces: z.number().int().min(1).max(500) })).min(1).max(300),
  confirmRepeat: z.boolean().optional(),
});

/**
 * «Напечатано» for the studio's own pieces on a roll layout: counts them on
 * the shelf and logs the print, once per `printId`. Does not touch orders,
 * prices or roll stock (the order lines write off their own metres).
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized", code: "forbidden" }, { status: 401 });
  if (user.role !== "workshop" && user.role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden", code: "forbidden" }, { status: 403 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Неверные данные", code: "invalid" }, { status: 400 });
  try {
    const res = await confirmFillerPrint(prisma, parsed.data, { id: user.id, name: user.name });
    if (!res.ok) {
      const { status, error, title, countedAt, countedBy } = res;
      return NextResponse.json({ error, code: error, title, countedAt, countedBy }, { status });
    }
    return NextResponse.json(res.result);
  } catch (error) {
    console.error("POST /api/workshop-board/filler-print:", error);
    return NextResponse.json({ error: "Не удалось посчитать", code: "failed" }, { status: 500 });
  }
}

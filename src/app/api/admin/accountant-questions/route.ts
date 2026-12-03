import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireQuestionsAccess } from "@/lib/accountantQuestions/guard";
import {
  QUESTION_INCLUDE,
  countQuestions,
  createData,
  findMissingLink,
  toQuestionDto,
} from "@/lib/accountantQuestions/server";
import { isQuestionStatus } from "@/lib/accountantQuestions/types";
import { parseCreateBody } from "@/lib/accountantQuestions/validation";

export const runtime = "nodejs";

/**
 * «Вопросы бухгалтеру» list.
 * Query: `status` = open | answered | done | cancelled | all (default all, comma list allowed),
 * `idno` = counterparty IDNO, `summary=1` = counts only (nav badge).
 * → `{ questions, counts }` (counts by status within the `idno` filter).
 */
export async function GET(request: NextRequest) {
  const g = await requireQuestionsAccess("read");
  if ("response" in g) return g.response;

  const sp = request.nextUrl.searchParams;
  const idno = sp.get("idno")?.trim() || null;
  const base: Prisma.AccountantQuestionWhereInput = idno ? { counterpartyIdno: idno } : {};
  const statusParam = (sp.get("status") ?? "all").trim();
  const statuses = statusParam === "all" || statusParam === "" ? [] : statusParam.split(",").map((s) => s.trim());
  if (statuses.some((s) => !isQuestionStatus(s))) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }

  try {
    const counts = await countQuestions(base);
    if (sp.get("summary") === "1") return NextResponse.json({ questions: [], counts });
    const rows = await prisma.accountantQuestion.findMany({
      where: statuses.length ? { ...base, status: { in: statuses } } : base,
      include: QUESTION_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    return NextResponse.json({ questions: rows.map(toQuestionDto), counts });
  } catch (error) {
    console.error("GET /api/admin/accountant-questions:", error);
    return NextResponse.json({ error: "Failed to load questions" }, { status: 500 });
  }
}

/**
 * Create (admin / superadmin). Body: one question object → 201 `{ question }`,
 * or an array of them (bulk seeding, ≤ 200, all-or-nothing) → 201 `{ created, ids }`.
 */
export async function POST(request: NextRequest) {
  const g = await requireQuestionsAccess("manage");
  if ("response" in g) return g.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = parseCreateBody(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error, details: parsed.details }, { status: 400 });

  try {
    const missing = await findMissingLink(parsed.items);
    if (missing) return NextResponse.json({ error: `Unknown ${missing}` }, { status: 400 });

    const created = await prisma.$transaction(
      parsed.items.map((item) =>
        prisma.accountantQuestion.create({ data: createData(item, g.user.id), include: QUESTION_INCLUDE }),
      ),
    );
    if (parsed.bulk) {
      return NextResponse.json({ created: created.length, ids: created.map((q) => q.id) }, { status: 201 });
    }
    return NextResponse.json({ question: toQuestionDto(created[0]!) }, { status: 201 });
  } catch (error) {
    console.error("POST /api/admin/accountant-questions:", error);
    return NextResponse.json({ error: "Failed to create" }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireQuestionsAccess } from "@/lib/accountantQuestions/guard";
import { findMissingLink, loadQuestion, parseOptions } from "@/lib/accountantQuestions/server";
import { decideQuestionPatch } from "@/lib/accountantQuestions/validation";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/** One question with its thread → `{ question }`. */
export async function GET(_request: NextRequest, { params }: Ctx) {
  const g = await requireQuestionsAccess("read");
  if ("response" in g) return g.response;
  const { id } = await params;
  const question = await loadQuestion(id);
  if (!question) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ question });
}

/**
 * Staff: edit fields, `status` done (needs `resolutionNote`) / cancelled / open.
 * Accountant: only `{ answerOption, message? }` → status answered. Matrix: `decideQuestionPatch`.
 */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const g = await requireQuestionsAccess("read");
  if ("response" in g) return g.response;
  const { id } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const current = await prisma.accountantQuestion.findUnique({
    where: { id },
    select: { status: true, options: true, answerOption: true },
  });
  if (!current) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const decision = decideQuestionPatch({
    role: g.user.role,
    userId: g.user.id,
    question: { status: current.status, options: parseOptions(current.options), answerOption: current.answerOption },
    body,
  });
  if (!decision.ok) {
    return NextResponse.json({ error: decision.error, details: decision.details }, { status: decision.status });
  }

  try {
    const missing = await findMissingLink([decision.update]);
    if (missing) return NextResponse.json({ error: `Unknown ${missing}` }, { status: 400 });

    const { options, ...rest } = decision.update;
    const data: Prisma.AccountantQuestionUncheckedUpdateInput = { ...rest, ...(options ? { options } : {}) };
    await prisma.$transaction([
      prisma.accountantQuestion.update({ where: { id }, data }),
      ...(decision.message
        ? [prisma.accountantQuestionMessage.create({ data: { questionId: id, authorId: g.user.id, text: decision.message } })]
        : []),
    ]);
    return NextResponse.json({ question: await loadQuestion(id) });
  } catch (error) {
    console.error("PATCH /api/admin/accountant-questions/[id]:", error);
    return NextResponse.json({ error: "Failed to update" }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireQuestionsAccess } from "@/lib/accountantQuestions/guard";
import { loadQuestion } from "@/lib/accountantQuestions/server";
import { messageSchema } from "@/lib/accountantQuestions/validation";

export const runtime = "nodejs";

/** Thread message (staff + accountant): `{ text }` → 201 `{ question }` (with the new message). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireQuestionsAccess("read");
  if ("response" in g) return g.response;
  const { id } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = messageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed", details: z.flattenError(parsed.error) }, { status: 400 });
  }

  const exists = await prisma.accountantQuestion.findUnique({ where: { id }, select: { id: true } });
  if (!exists) return NextResponse.json({ error: "Not found" }, { status: 404 });

  try {
    await prisma.$transaction([
      prisma.accountantQuestionMessage.create({ data: { questionId: id, authorId: g.user.id, text: parsed.data.text } }),
      // Bump updatedAt so the list shows recent activity.
      prisma.accountantQuestion.update({ where: { id }, data: { updatedAt: new Date() } }),
    ]);
    return NextResponse.json({ question: await loadQuestion(id) }, { status: 201 });
  } catch (error) {
    console.error("POST /api/admin/accountant-questions/[id]/messages:", error);
    return NextResponse.json({ error: "Failed to post" }, { status: 500 });
  }
}

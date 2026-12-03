import { NextResponse } from "next/server";
import type { User } from "@prisma/client";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { canManageAccountantQuestions, canReadAccountantQuestions } from "@/lib/roles";

type Guarded = { user: User } | { response: NextResponse };

/** «Вопросы бухгалтеру» route guard. `manage` = owner-side writes (create); otherwise read + thread. */
export async function requireQuestionsAccess(mode: "read" | "manage"): Promise<Guarded> {
  const user = await getBookkeepingSessionUser();
  if (!user) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const allowed = mode === "manage" ? canManageAccountantQuestions(user.role) : canReadAccountantQuestions(user.role);
  if (!allowed) return { response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { user };
}

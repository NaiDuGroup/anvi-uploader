/**
 * The staff group became a supergroup (Telegram changes its id; the old TELEGRAM_BOOK_CHAT_ID stops
 * working): one «Журнал» line, and the admin status block shows the new id until the env is updated.
 */
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/settlements/audit";
import { bookChatId } from "./config";

type Env = Readonly<Record<string, string | undefined>>;

export const GROUP_MIGRATED_ACTION = "telegram_group_migrated";

export async function recordGroupMigration(fromChatId: string, toChatId: string): Promise<void> {
  // Telegram tells both chats (old and new): one line is enough.
  const seen = await prisma.reconciliationAuditLog.findFirst({
    where: { action: GROUP_MIGRATED_ACTION, entityId: fromChatId },
    select: { id: true },
  });
  if (seen) return;
  await writeAudit(null, {
    action: GROUP_MIGRATED_ACTION,
    entityType: "telegram_group",
    entityId: fromChatId,
    details: { channel: "telegram", fromChatId, toChatId },
  });
}

/** The new id when the configured group moved to a supergroup (env not updated yet), else null. */
export async function pendingGroupMigration(env: Env = process.env): Promise<string | null> {
  const current = bookChatId(env);
  if (!current) return null;
  const row = await prisma.reconciliationAuditLog.findFirst({
    where: { action: GROUP_MIGRATED_ACTION, entityId: current },
    orderBy: { at: "desc" },
    select: { details: true },
  });
  const d = row?.details;
  const to = d && typeof d === "object" && !Array.isArray(d) ? (d as { toChatId?: unknown }).toChatId : null;
  return typeof to === "string" && to !== current ? to : null;
}

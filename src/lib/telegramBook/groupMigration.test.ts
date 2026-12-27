/** The staff group became a supergroup: one journal line, and the admin status shows the new id until the env is updated. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const audit: Array<{ action: string; entityId: string | null; details: unknown; at: Date }> = [];
  const prisma = {
    reconciliationAuditLog: {
      findFirst: vi.fn(async ({ where }: { where: { action: string; entityId: string } }) =>
        audit.filter((a) => a.action === where.action && a.entityId === where.entityId).at(-1) ?? null,
      ),
      createMany: vi.fn(async ({ data }: { data: Array<{ action: string; entityId: string | null; details: unknown }> }) => {
        for (const d of data) audit.push({ ...d, at: new Date() });
        return { count: data.length };
      }),
    },
  };
  return { audit, prisma };
});
vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }));

import { pendingGroupMigration, recordGroupMigration } from "./groupMigration";

beforeEach(() => {
  db.audit.length = 0;
});

describe("group → supergroup", () => {
  it("one journal line (Telegram tells both chats); the status shows the new id while the env has the old one", async () => {
    await recordGroupMigration("-4001", "-1004001");
    await recordGroupMigration("-4001", "-1004001");
    expect(db.audit).toHaveLength(1);
    expect(db.audit[0]).toMatchObject({ action: "telegram_group_migrated", entityId: "-4001", details: { fromChatId: "-4001", toChatId: "-1004001" } });
    expect(await pendingGroupMigration({ TELEGRAM_BOOK_CHAT_ID: "-4001" })).toBe("-1004001");
    // Env updated + redeployed: the warning is gone.
    expect(await pendingGroupMigration({ TELEGRAM_BOOK_CHAT_ID: "-1004001" })).toBeNull();
    expect(await pendingGroupMigration({})).toBeNull();
  });
});

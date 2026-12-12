import { describe, expect, it, vi } from "vitest";

const prismaProxy = vi.hoisted(
  () =>
    new Proxy(
      {},
      {
        get() {
          throw new Error("register route must not touch the database");
        },
      },
    ),
);
vi.mock("@/lib/prisma", () => ({ prisma: prismaProxy }));

import { POST } from "./route";

describe("POST /api/cabinet/auth/register", () => {
  it("is closed: 410 registration_closed, no database access", async () => {
    const res = await POST();
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ error: "registration_closed" });
  });
});

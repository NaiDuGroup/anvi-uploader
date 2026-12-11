import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const db = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
    update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "u2", name: "x", displayName: null, ...data })),
    create: vi.fn(),
    findFirst: vi.fn(async () => null),
  },
  session: { deleteMany: vi.fn(async () => ({ count: 0 })) },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth", () => ({
  getSessionUser: vi.fn(async () => ({ id: "root", role: "superadmin" })),
  hashPassword: (p: string) => `hash:${p}`,
}));

import { PATCH } from "./route";
import { POST } from "../route";

function patch(body: unknown, id = "u2") {
  return PATCH(
    new NextRequest(`http://localhost/api/admin/users/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

beforeEach(() => {
  db.user.findUnique.mockReset();
  db.user.update.mockClear();
  db.user.create.mockReset();
  db.session.deleteMany.mockClear();
});

describe("PATCH /api/admin/users/[id] — cabinet (customer) role guard", () => {
  it("refuses turning a cabinet login into staff", async () => {
    db.user.findUnique.mockResolvedValue({ id: "u2", role: "customer" });
    const res = await patch({ role: "admin" });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("customer_role_locked");
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("refuses turning staff into a cabinet login", async () => {
    db.user.findUnique.mockResolvedValue({ id: "u2", role: "workshop" });
    const res = await patch({ role: "customer" });
    expect(res.status).toBe(400);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("still lets a cabinet login get a new name / password (role unchanged)", async () => {
    db.user.findUnique.mockResolvedValue({ id: "u2", role: "customer" });
    const res = await patch({ displayName: "Dima", role: "customer", password: "secret1" });
    expect(res.status).toBe(200);
    expect(db.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { displayName: "Dima", role: "customer", password: "hash:secret1" } }),
    );
    expect(db.session.deleteMany).not.toHaveBeenCalled();
  });

  it("staff role changes keep working", async () => {
    db.user.findUnique.mockResolvedValue({ id: "u2", role: "admin" });
    const res = await patch({ role: "workshop" });
    expect(res.status).toBe(200);
    expect(db.session.deleteMany).toHaveBeenCalledWith({ where: { userId: "u2" } });
  });
});

describe("POST /api/admin/users — no cabinet logins", () => {
  it("rejects role customer", async () => {
    const res = await POST(
      new NextRequest("http://localhost/api/admin/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "c1", role: "customer", password: "secret1" }),
      }),
    );
    expect(res.status).toBe(400);
    expect(db.user.create).not.toHaveBeenCalled();
  });
});

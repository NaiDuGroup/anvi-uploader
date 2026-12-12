/**
 * «Доп. контакты» on the client card: create / update round-trip and the
 * Клиенты search (text + phone digits with separators ignored).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const db = vi.hoisted(() => {
  const rows = new Map<string, Record<string, unknown>>();
  const prisma = {
    studioCustomer: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: "c1", ...data };
        rows.set("c1", row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => rows.get(where.id) ?? null),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = { ...rows.get(where.id), ...data, userAccount: null };
        rows.set(where.id, row);
        return row;
      }),
      findMany: vi.fn<(args: unknown) => Promise<Array<{ id: string }>>>(async () => []),
      count: vi.fn(async () => 0),
    },
    order: {
      aggregate: vi.fn(async () => ({ _sum: { price: null } })),
      groupBy: vi.fn(async () => []),
    },
    user: { update: vi.fn() },
    $queryRaw: vi.fn(async () => [{ id: "c1" }]),
  };
  return { rows, prisma };
});
vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }));
vi.mock("@/lib/auth", () => ({
  getSessionUser: vi.fn(async () => ({ id: "root", role: "superadmin" })),
}));
vi.mock("@/lib/clientDuplicatesServer", () => ({
  findDuplicateClient: vi.fn(async () => null),
  duplicateClientResponseBody: vi.fn(),
}));

import { GET, POST } from "./route";
import { PATCH } from "./[id]/route";
import { extraContactsSearchText } from "@/lib/clientsListSql";
import { phoneSearchDigitVariants } from "@/lib/phoneNormalize";

const LEGAL = { kind: "LEGAL", companyName: "ACME SRL", companyIdno: "1003600000000", personName: "Ion", phone: "069123456" };

function post(body: unknown) {
  return POST(
    new NextRequest("http://localhost/api/admin/clients", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function patch(body: unknown, id = "c1") {
  return PATCH(
    new NextRequest(`http://localhost/api/admin/clients/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

beforeEach(() => {
  db.rows.clear();
  vi.clearAllMocks();
});

describe("«Доп. контакты» create / update", () => {
  it("POST stores the trimmed text, empty → null", async () => {
    const res = await post({ ...LEGAL, extraContacts: "  Arsenii L., 022 755 786\nMaria 069 000 111  " });
    expect(res.status).toBe(201);
    expect((await res.json()).extraContacts).toBe("Arsenii L., 022 755 786\nMaria 069 000 111");

    const empty = await post({ ...LEGAL, extraContacts: "   " });
    expect((await empty.json()).extraContacts).toBeNull();
  });

  it("POST rejects text over 1000 characters", async () => {
    const res = await post({ ...LEGAL, extraContacts: "x".repeat(1001) });
    expect(res.status).toBe(400);
    expect(db.prisma.studioCustomer.create).not.toHaveBeenCalled();
  });

  it("PATCH updates, keeps when absent, clears with an empty string", async () => {
    await post({ ...LEGAL, extraContacts: "Arsenii L., 022 755 786" });

    let res = await patch({ ...LEGAL, extraContacts: "Maria 069 000 111" });
    expect(res.status).toBe(200);
    expect((await res.json()).extraContacts).toBe("Maria 069 000 111");

    // Dealer toggle alone: the text stays.
    res = await patch({ isDealer: true });
    expect((await res.json()).extraContacts).toBe("Maria 069 000 111");

    res = await patch({ extraContacts: "" });
    expect((await res.json()).extraContacts).toBeNull();
  });
});

describe("Клиенты search in «Доп. контакты»", () => {
  it("phone digit forms match the text with separators dropped", () => {
    const text = extraContactsSearchText("Arsenii L., 022 755 786\nMaria (069) 000-111");
    for (const q of ["022755786", "22755786", "022 755 786", "069000111"]) {
      const variants = phoneSearchDigitVariants(q);
      expect(variants.some((d) => text.includes(d))).toBe(true);
    }
    // Two phones in one text do not run together.
    expect(text.includes("786069")).toBe(false);
  });

  it("GET adds the text match and the SQL digit match to the search", async () => {
    const res = await GET(new NextRequest("http://localhost/api/admin/clients?search=22755786&sort=updated"));
    expect(res.status).toBe(200);
    expect(db.prisma.$queryRaw).toHaveBeenCalledTimes(1);
    const where = db.prisma.studioCustomer.findMany.mock.calls[0][0] as {
      where: { AND: Array<{ OR?: unknown[] }> };
    };
    const or = where.where.AND[0].OR ?? [];
    expect(or).toContainEqual({ extraContacts: { contains: "22755786", mode: "insensitive" } });
    expect(or).toContainEqual({ id: { in: ["c1"] } });
  });

  it("a text search does not run the digit SQL", async () => {
    await GET(new NextRequest("http://localhost/api/admin/clients?search=Arsenii&sort=updated"));
    expect(db.prisma.$queryRaw).not.toHaveBeenCalled();
  });
});

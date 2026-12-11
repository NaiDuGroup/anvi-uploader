import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

type Row = Record<string, unknown> & { id: string };
const db = vi.hoisted(() => {
  const state = { customers: [] as Row[], users: [] as Row[] };
  const tx = {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { studioCustomerId: string } }) =>
        state.users.find((u) => u.studioCustomerId === where.studioCustomerId) ?? null,
      ),
      create: vi.fn(async ({ data }: { data: Row }) => {
        const u = { ...data, id: `user-${state.users.length + 1}` };
        state.users.push(u);
        return u;
      }),
    },
    studioCustomer: {
      create: vi.fn(async ({ data }: { data: Row }) => {
        const c = { ...data, id: `new-${state.customers.length + 1}` };
        state.customers.push(c);
        return c;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Row }) => {
        const c = state.customers.find((x) => x.id === where.id)!;
        Object.assign(c, data);
        return c;
      }),
    },
  };
  const endsWith = (v: unknown, s: string) => typeof v === "string" && v.endsWith(s);
  return {
    state,
    tx,
    prisma: {
      user: {
        findUnique: vi.fn(async ({ where }: { where: { phoneNormalized: string } }) =>
          state.users.find((u) => u.phoneNormalized === where.phoneNormalized) ?? null,
        ),
        findMany: vi.fn(async ({ where }: { where: { phoneNormalized: { endsWith: string } } }) =>
          state.users.filter((u) => endsWith(u.phoneNormalized, where.phoneNormalized.endsWith)),
        ),
      },
      studioCustomer: {
        findMany: vi.fn(async ({ where }: { where: { OR: Record<string, { endsWith?: string; not?: null }>[] } }) =>
          state.customers.filter((c) =>
            where.OR.some((cond) =>
              cond.phoneNormalized?.endsWith
                ? endsWith(c.phoneNormalized, cond.phoneNormalized.endsWith)
                : cond.companyIdno
                  ? c.companyIdno != null
                  : false,
            ),
          ),
        ),
      },
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    },
  };
});
vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }));
vi.mock("@/lib/auth", () => ({
  CUSTOMER_SESSION_COOKIE: "cs",
  createSession: vi.fn(async () => "tok"),
  hashPassword: (p: string) => `hash:${p}`,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn() }) }));

import { POST } from "./route";

function register(body: Record<string, unknown>) {
  return POST(
    new NextRequest("http://localhost/api/cabinet/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "secret12", ...body }),
    }),
  );
}

const dealer = () => ({
  id: "dealer",
  kind: "LEGAL",
  phone: "061199436",
  phoneNormalized: "061199436",
  companyName: "Kreatiff Studio SRL",
  personName: null,
  companyIdno: "1018600041520",
  email: null,
  isDealer: true,
});

beforeEach(() => {
  db.state.customers = [dealer()];
  db.state.users = [];
  vi.clearAllMocks();
});

describe("POST /api/cabinet/auth/register — existing client cards", () => {
  it("links to the existing card when the phone is typed as +373…, without touching its data", async () => {
    const res = await register({ kind: "LEGAL", phone: "+37361199436", companyName: "Other name", companyIdno: "1018600041520", email: "a@b.md" });
    expect(res.status).toBe(201);
    expect((await res.json()).studioCustomerId).toBe("dealer");
    expect(db.tx.studioCustomer.create).not.toHaveBeenCalled();
    const card = db.state.customers[0];
    expect(card).toMatchObject({ companyName: "Kreatiff Studio SRL", isDealer: true, kind: "LEGAL", phone: "061199436", email: "a@b.md" });
    expect(db.state.users[0]).toMatchObject({ role: "customer", studioCustomerId: "dealer" });
  });

  it("links a dealer company that registers as a person by phone", async () => {
    const res = await register({ kind: "INDIVIDUAL", phone: "37361199436", personName: "Dima" });
    expect(res.status).toBe(201);
    expect((await res.json()).studioCustomerId).toBe("dealer");
    expect(db.state.customers).toHaveLength(1);
  });

  it("refuses when the IDNO matches but the phone does not (no new card, no link)", async () => {
    const res = await register({ kind: "LEGAL", phone: "060000111", companyName: "X", companyIdno: "1018 6000 41520" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("client_exists_contact_studio");
    expect(db.state.customers).toHaveLength(1);
    expect(db.state.users).toHaveLength(0);
  });

  it("keeps refusing when the matched card already has a cabinet login", async () => {
    db.state.users.push({ id: "old", phoneNormalized: "999999999", studioCustomerId: "dealer" });
    const res = await register({ kind: "LEGAL", phone: "+373 61 199 436", companyName: "X", companyIdno: "1018600041520" });
    expect(res.status).toBe(409);
    expect(db.state.users).toHaveLength(1);
  });

  it("refuses a second login for the same phone in another format", async () => {
    db.state.users.push({ id: "old", phoneNormalized: "37361199436", studioCustomerId: null });
    const res = await register({ kind: "INDIVIDUAL", phone: "061199436", personName: "Dima" });
    expect(res.status).toBe(409);
  });

  it("creates a fresh card when nothing matches", async () => {
    const res = await register({ kind: "INDIVIDUAL", phone: "069123456", personName: "Ana" });
    expect(res.status).toBe(201);
    expect(db.state.customers).toHaveLength(2);
    expect(db.state.customers[1]).toMatchObject({ kind: "INDIVIDUAL", personName: "Ana", phoneNormalized: "069123456" });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Account = { id: string; name: string; displayName: null; role: string; password: string; phoneNormalized: string };

const db = vi.hoisted(() => ({ accounts: [] as Account[] }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findMany: async ({ where }: { where: { phoneNormalized: { in: string[] }; role: string } }) =>
        db.accounts.filter((a) => where.phoneNormalized.in.includes(a.phoneNormalized) && a.role === where.role),
    },
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: () => undefined }) }));
vi.mock("@/lib/auth", () => ({
  CUSTOMER_SESSION_COOKIE: "customer_session",
  createSession: async () => "token",
  verifyPassword: (given: string, stored: string) => given === stored,
}));

import { POST } from "./route";

const account = (id: string, phoneNormalized: string, password = "secret-pass", role = "customer"): Account => ({
  id,
  name: id,
  displayName: null,
  role,
  password,
  phoneNormalized,
});

async function login(phone: string, password = "secret-pass") {
  const res = await POST(
    new NextRequest("https://print.anvi.md/api/cabinet/auth/login", {
      method: "POST",
      body: JSON.stringify({ phone, password }),
    }),
  );
  return { status: res.status, id: ((await res.json()) as { id?: string }).id };
}

beforeEach(() => {
  db.accounts = [];
});

describe("POST /api/cabinet/auth/login", () => {
  const forms = ["069123456", "069 123 456", "69123456", "37369123456", "+373 69 123 456", "+373 (69) 123-456", "0037369123456"];

  it("opens the account however the phone is typed and however it is stored", async () => {
    for (const stored of ["37369123456", "069123456", "69123456"]) {
      db.accounts = [account("dealer", stored)];
      for (const typed of forms) expect(await login(typed), `${typed} → ${stored}`).toEqual({ status: 200, id: "dealer" });
    }
  });

  it("a wrong password, another number and a staff account stay closed", async () => {
    db.accounts = [account("dealer", "37369123456"), account("staff", "37369000000", "secret-pass", "admin")];
    expect((await login("069123456", "wrong-pass")).status).toBe(401);
    expect((await login("069123457")).status).toBe(401);
    expect((await login("069000000")).status).toBe(401);
  });

  it("two accounts on one number: the form as typed wins, else the password decides", async () => {
    db.accounts = [account("a", "37369123456"), account("b", "069123456")];
    expect((await login("069123456")).id).toBe("b");
    expect((await login("+37369123456")).id).toBe("a");
    db.accounts[1].password = "other-pass";
    expect((await login("069123456")).id).toBe("a");
  });
});

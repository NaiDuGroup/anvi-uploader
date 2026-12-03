import { beforeEach, describe, expect, it, vi } from "vitest";

const state: { token: string | undefined; role: string } = { token: undefined, role: "admin" };
const created: string[] = [];

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "admin_session" && state.token ? { value: state.token } : undefined) }),
}));
vi.mock("./prisma", () => ({
  prisma: {
    session: {
      findUnique: async ({ where }: { where: { token: string } }) =>
        where.token === state.token
          ? { id: "s1", token: state.token, expiresAt: new Date(Date.now() + 60_000), user: { id: "u1", name: "u", role: state.role } }
          : null,
      delete: async () => ({}),
      create: async ({ data }: { data: { token: string } }) => {
        created.push(data.token);
        return data;
      },
    },
  },
}));

import { createSession, getBookkeepingSessionUser, getSessionUser } from "./auth";

beforeEach(() => {
  state.token = undefined;
  state.role = "admin";
  created.length = 0;
});

describe("accountant sessions", () => {
  it("login gives the accountant a prefixed token, staff a plain one", async () => {
    const acc = await createSession("u1", "accountant");
    const adm = await createSession("u2", "superadmin");
    const legacy = await createSession("u3");
    expect(acc.startsWith("acct_")).toBe(true);
    expect(adm.startsWith("acct_")).toBe(false);
    expect(legacy.startsWith("acct_")).toBe(false);
    expect(created).toEqual([acc, adm, legacy]);
  });

  it("getSessionUser never returns the accountant; the bookkeeping getter does", async () => {
    state.role = "accountant";
    state.token = "acct_abc";
    expect(await getSessionUser()).toBeNull();
    expect((await getBookkeepingSessionUser())?.role).toBe("accountant");
  });

  it("staff keep working with both getters", async () => {
    state.role = "superadmin";
    state.token = "abc";
    expect((await getSessionUser())?.role).toBe("superadmin");
    expect((await getBookkeepingSessionUser())?.role).toBe("superadmin");
  });

  it("role and token prefix must agree (role changed after login → signed out)", async () => {
    state.role = "accountant";
    state.token = "abc"; // made accountant after logging in as staff: the middleware would not fence this token
    expect(await getBookkeepingSessionUser()).toBeNull();
    expect(await getSessionUser()).toBeNull();
    state.role = "superadmin";
    state.token = "acct_abc"; // promoted from accountant: log in again
    expect(await getBookkeepingSessionUser()).toBeNull();
    expect(await getSessionUser()).toBeNull();
  });

  it("customers never pass either getter", async () => {
    state.role = "customer";
    state.token = "abc";
    expect(await getSessionUser()).toBeNull();
    expect(await getBookkeepingSessionUser()).toBeNull();
  });
});

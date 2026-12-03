/**
 * Second layer of the accountant fence (independent of the middleware): call every /api/admin handler
 * as an accountant and check the route itself refuses (401/403) everything outside the allowlist —
 * without touching the database — and lets the allowlisted calls past its guard.
 */
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { isAccountantApiAllowed } from "./accountantAccess";
import { listApiRoutes } from "./apiRouteInventory";

const ACCOUNTANT = {
  id: "acc-1",
  name: "acc",
  displayName: "Бухгалтер",
  role: "accountant",
  password: "x",
  studioCustomerId: null,
  phoneNormalized: null,
  seenAnnouncements: [],
};

class DbTouched extends Error {
  constructor(what: string) {
    super(`DB touched: ${what}`);
  }
}

/**
 * Any Prisma call rejects: a refused call must not reach the database. (A pre-handled rejected promise,
 * so parallel queries in an allowed handler don't surface as unhandled rejections.)
 */
function prismaTrap(pathSoFar = "prisma"): unknown {
  return new Proxy(() => {}, {
    get: (_t, prop) => (prop === "then" ? undefined : prismaTrap(`${pathSoFar}.${String(prop)}`)),
    apply: () => {
      const p = Promise.reject(new DbTouched(pathSoFar));
      p.catch(() => {});
      return p;
    },
  });
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaTrap(), default: prismaTrap() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => {}, delete: () => {}, has: () => false }),
  headers: async () => new Headers(),
}));
// The real auth contract for an accountant session (see auth.test.ts): staff getter → null, bookkeeping getter → user.
vi.mock("@/lib/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth")>("@/lib/auth");
  return {
    ...actual,
    getSessionUser: async () => null,
    getBookkeepingSessionUser: async () => ACCOUNTANT,
    getCustomerSessionUser: async () => null,
    getMaybeCustomerUser: async () => null,
  };
});

const routes = listApiRoutes().filter((r) => r.route.startsWith("/api/admin/"));

function paramsFor(names: string[]): Promise<Record<string, string | string[]>> {
  const p: Record<string, string | string[]> = {};
  for (const n of names) p[n] = n === "idno" ? "1003600000000" : "x1";
  return Promise.resolve(p);
}

async function callHandler(
  handler: (req: NextRequest, ctx: { params: Promise<Record<string, string | string[]>> }) => Promise<Response>,
  method: string,
  sample: string,
  params: string[],
): Promise<{ status: number } | { threw: unknown }> {
  const url = `http://localhost:3000${sample}?key=receipts/1003600000000/a.jpg&idno=1003600000000`;
  const init: ConstructorParameters<typeof NextRequest>[1] =
    method === "GET" || method === "HEAD"
      ? { method }
      : { method, body: "{}", headers: { "content-type": "application/json" } };
  try {
    const res = await handler(new NextRequest(url, init), { params: paramsFor(params) });
    return { status: res.status };
  } catch (e) {
    return { threw: e };
  }
}

describe("every /api/admin route refuses an accountant outside the allowlist", () => {
  beforeAll(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("covers the admin API", () => {
    expect(routes.length).toBeGreaterThan(150);
  });

  for (const r of routes) {
    for (const method of r.methods) {
      const allowed = isAccountantApiAllowed(method, r.sample);
      it(`${method} ${r.route} → ${allowed ? "passes the guard" : "401/403"}`, async () => {
        const mod = (await import(/* @vite-ignore */ r.file)) as Record<string, unknown>;
        const handler = mod[method] as Parameters<typeof callHandler>[0];
        expect(typeof handler).toBe("function");
        const out = await callHandler(handler, method, r.sample, r.params);
        if (allowed) {
          // Past the guard: it then hit the (trapped) database, or answered something other than 401/403.
          if ("status" in out) expect([401, 403]).not.toContain(out.status);
        } else {
          if ("threw" in out) throw out.threw;
          expect([401, 403]).toContain(out.status);
        }
      }, 20_000);
    }
  }
});

describe("file-by-key for an accountant", () => {
  it("serves POS receipt photos only, not order uploads", async () => {
    const mod = await import("@/app/api/admin/file-by-key/route");
    const res = await mod.GET(new NextRequest("http://localhost:3000/api/admin/file-by-key?key=uploads/order/a.png"));
    expect(res.status).toBe(403);
  });
});

import { describe, expect, it, vi } from "vitest";

vi.mock("./dealerIdsCache", () => ({
  getDealerIds: vi.fn(async () => ({
    userIds: ["11111111-1111-4111-8111-111111111111"],
    clientIds: ["22222222-2222-4222-8222-222222222222"],
  })),
}));

import { getDealerIds } from "./dealerIdsCache";
import {
  isUuid,
  normalizeClientParam,
  normalizeCreatedByParam,
  parseClientParam,
  parseCreatedByParam,
} from "./orderOwnerFilterParams";
import { clientFilterSql, createdByFilterSql, orderOwnerFilterSql } from "./orderOwnerFilterSql";

const USER = "03c5febd-e391-4fa7-a4d1-779e8e7359aa";
const OTHER = "556BA21E-BCB5-4E33-B37E-3717055EBC7E";

/** Collapse whitespace so assertions don't depend on template indentation. */
const flat = (s: string) => s.replace(/\s+/g, " ").trim();

describe("parseCreatedByParam", () => {
  it("accepts the keywords", () => {
    for (const k of ["mine", "dealers", "shop", "guests"] as const) {
      expect(parseCreatedByParam(k)).toEqual({ kind: k });
    }
  });

  it("accepts a user uuid (lower-cased)", () => {
    expect(parseCreatedByParam(OTHER)).toEqual({ kind: "user", userId: OTHER.toLowerCase() });
  });

  it("ignores unknown values and junk", () => {
    expect(parseCreatedByParam("")).toBeNull();
    expect(parseCreatedByParam(null)).toBeNull();
    expect(parseCreatedByParam("admin")).toBeNull();
    expect(parseCreatedByParam("1; DROP TABLE orders")).toBeNull();
    expect(parseCreatedByParam("03c5febd-e391-4fa7-a4d1")).toBeNull();
  });

  it("maps legacy onlyMine=true to «Мои» only when createdBy is empty", () => {
    expect(parseCreatedByParam("", true)).toEqual({ kind: "mine" });
    expect(parseCreatedByParam(undefined, true)).toEqual({ kind: "mine" });
    expect(parseCreatedByParam("shop", true)).toEqual({ kind: "shop" });
    // Junk createdBy + legacy flag: the legacy flag still wins over "no filter".
    expect(parseCreatedByParam("junk", true)).toEqual({ kind: "mine" });
  });
});

describe("parseClientParam", () => {
  it("accepts dealers and a client uuid", () => {
    expect(parseClientParam("dealers")).toEqual({ kind: "dealers" });
    expect(parseClientParam(` ${OTHER} `)).toEqual({ kind: "client", clientId: OTHER.toLowerCase() });
  });

  it("ignores anything else", () => {
    expect(parseClientParam("")).toBeNull();
    expect(parseClientParam("mine")).toBeNull();
    expect(parseClientParam("abc")).toBeNull();
  });
});

describe("normalize*Param", () => {
  it("round-trips valid values and drops junk", () => {
    expect(normalizeCreatedByParam("guests")).toBe("guests");
    expect(normalizeCreatedByParam(OTHER)).toBe(OTHER.toLowerCase());
    expect(normalizeCreatedByParam("nope")).toBe("");
    expect(normalizeClientParam("dealers")).toBe("dealers");
    expect(normalizeClientParam("x")).toBe("");
  });

  it("isUuid", () => {
    expect(isUuid(USER)).toBe(true);
    expect(isUuid("not-a-uuid")).toBe(false);
  });
});

describe("createdByFilterSql", () => {
  it("no filter → empty", () => {
    expect(flat(createdByFilterSql(null, { userId: USER }).sql)).toBe("");
  });

  it("mine → current user", () => {
    const sql = createdByFilterSql({ kind: "mine" }, { userId: USER });
    expect(flat(sql.sql)).toBe("AND created_by = ?");
    expect(sql.values).toEqual([USER]);
  });

  it("specific staff user", () => {
    const sql = createdByFilterSql({ kind: "user", userId: "u-1" }, { userId: USER });
    expect(flat(sql.sql)).toBe("AND created_by = ?");
    expect(sql.values).toEqual(["u-1"]);
  });

  it("dealers → ANY(cached ids); no dealers → no rows", () => {
    const sql = createdByFilterSql({ kind: "dealers" }, { userId: USER, dealerUserIds: ["a", "b"] });
    expect(flat(sql.sql)).toBe("AND created_by = ANY(?)");
    expect(sql.values).toEqual([["a", "b"]]);
    expect(flat(createdByFilterSql({ kind: "dealers" }, { userId: USER, dealerUserIds: [] }).sql)).toBe(
      "AND FALSE",
    );
  });

  it("shop and guests have no parameters", () => {
    expect(flat(createdByFilterSql({ kind: "shop" }, { userId: USER }).sql)).toBe("AND source = 'shop'");
    const guests = createdByFilterSql({ kind: "guests" }, { userId: USER });
    expect(flat(guests.sql)).toBe("AND created_by IS NULL AND source <> 'shop'");
    expect(guests.values).toEqual([]);
  });
});

describe("clientFilterSql", () => {
  it("specific client and dealers", () => {
    const one = clientFilterSql({ kind: "client", clientId: "c-1" });
    expect(flat(one.sql)).toBe("AND client_id = ?");
    expect(one.values).toEqual(["c-1"]);
    const dealers = clientFilterSql({ kind: "dealers" }, { dealerClientIds: ["c-1", "c-2"] });
    expect(flat(dealers.sql)).toBe("AND client_id = ANY(?)");
    expect(dealers.values).toEqual([["c-1", "c-2"]]);
    expect(flat(clientFilterSql({ kind: "dealers" }, { dealerClientIds: [] }).sql)).toBe("AND FALSE");
  });
});

describe("orderOwnerFilterSql", () => {
  it("default path: empty SQL and no dealer-cache lookup", async () => {
    vi.mocked(getDealerIds).mockClear();
    const sql = await orderOwnerFilterSql(USER, {});
    expect(flat(sql.sql)).toBe("");
    const mine = await orderOwnerFilterSql(USER, { onlyMine: true });
    expect(flat(mine.sql)).toBe("AND created_by = ?");
    expect(getDealerIds).not.toHaveBeenCalled();
  });

  it("combines both filters and loads dealers only when needed", async () => {
    vi.mocked(getDealerIds).mockClear();
    const sql = await orderOwnerFilterSql(USER, { createdBy: "dealers", client: "dealers" });
    expect(flat(sql.sql)).toBe("AND created_by = ANY(?) AND client_id = ANY(?)");
    expect(sql.values).toEqual([
      ["11111111-1111-4111-8111-111111111111"],
      ["22222222-2222-4222-8222-222222222222"],
    ]);
    expect(getDealerIds).toHaveBeenCalledTimes(1);
  });

  it("ignores junk params", async () => {
    const sql = await orderOwnerFilterSql(USER, { createdBy: "' OR 1=1 --", client: "x" });
    expect(flat(sql.sql)).toBe("");
  });
});

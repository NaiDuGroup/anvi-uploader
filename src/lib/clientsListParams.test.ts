import { describe, expect, it } from "vitest";
import {
  DEFAULT_CLIENTS_LIST_STATE,
  escapeLikePattern,
  isLegalKind,
  chisinauDaysBetween,
  clientsFiltersActive,
  clientsListQuery,
  lastOrderRelative,
  nextClientsSort,
  parseClientsListParams,
} from "./clientsListParams";

describe("parseClientsListParams", () => {
  it("gives the defaults for an empty query", () => {
    expect(parseClientsListParams(new URLSearchParams())).toEqual(DEFAULT_CLIENTS_LIST_STATE);
  });

  it("reads every param", () => {
    const s = parseClientsListParams(
      new URLSearchParams("search=%20Ion%20&debtors=1&dealers=1&kind=LEGAL&portal=1&sort=debt&dir=asc&page=3&limit=100"),
    );
    expect(s).toEqual({
      search: "Ion",
      debtors: true,
      dealers: true,
      kind: "LEGAL",
      portal: true,
      sort: "debt",
      dir: "asc",
      page: 3,
      limit: 100,
    });
  });

  it("falls back on broken values", () => {
    const s = parseClientsListParams(new URLSearchParams("kind=X&sort=drop&dir=up&page=-2&limit=7&debtors=true"));
    expect(s.kind).toBe("");
    expect(s.sort).toBe("updated");
    expect(s.dir).toBe("desc");
    expect(s.page).toBe(1);
    expect(s.limit).toBe(50);
    expect(s.debtors).toBe(false);
  });

  it("uses the column's default direction when dir is missing", () => {
    expect(parseClientsListParams(new URLSearchParams("sort=name")).dir).toBe("asc");
    expect(parseClientsListParams(new URLSearchParams("sort=lastOrder")).dir).toBe("desc");
  });
});

describe("clientsListQuery", () => {
  it("writes nothing for the defaults", () => {
    expect(clientsListQuery(DEFAULT_CLIENTS_LIST_STATE)).toBe("");
    expect(clientsListQuery(DEFAULT_CLIENTS_LIST_STATE, { alwaysLimit: true })).toBe("limit=50");
  });

  it("round-trips through parse", () => {
    const state = {
      ...DEFAULT_CLIENTS_LIST_STATE,
      search: "SRL",
      dealers: true,
      kind: "INDIVIDUAL" as const,
      portal: true,
      sort: "name" as const,
      dir: "desc" as const,
      page: 2,
      limit: 15 as const,
    };
    expect(parseClientsListParams(new URLSearchParams(clientsListQuery(state)))).toEqual(state);
  });

  it("omits the default direction of the sort column", () => {
    expect(clientsListQuery({ ...DEFAULT_CLIENTS_LIST_STATE, sort: "name", dir: "asc" })).toBe("sort=name");
    expect(clientsListQuery({ ...DEFAULT_CLIENTS_LIST_STATE, sort: "orders", dir: "asc" })).toBe("sort=orders&dir=asc");
  });
});

describe("nextClientsSort", () => {
  it("flips the same column and starts another at its default", () => {
    expect(nextClientsSort({ sort: "debt", dir: "desc" }, "debt")).toEqual({ sort: "debt", dir: "asc" });
    expect(nextClientsSort({ sort: "debt", dir: "desc" }, "name")).toEqual({ sort: "name", dir: "asc" });
    expect(nextClientsSort({ sort: "name", dir: "asc" }, "lastOrder")).toEqual({ sort: "lastOrder", dir: "desc" });
  });
});

describe("clientsFiltersActive", () => {
  it("is off for the defaults and on for any filter (sort and page do not count)", () => {
    expect(clientsFiltersActive(DEFAULT_CLIENTS_LIST_STATE)).toBe(false);
    expect(clientsFiltersActive({ ...DEFAULT_CLIENTS_LIST_STATE, sort: "debt", page: 3 })).toBe(false);
    expect(clientsFiltersActive({ ...DEFAULT_CLIENTS_LIST_STATE, search: "  " })).toBe(false);
    expect(clientsFiltersActive({ ...DEFAULT_CLIENTS_LIST_STATE, kind: "LEGAL" })).toBe(true);
    expect(clientsFiltersActive({ ...DEFAULT_CLIENTS_LIST_STATE, portal: true })).toBe(true);
  });
});

describe("lastOrderRelative", () => {
  const now = new Date("2026-12-12T10:00:00Z");

  it("counts Chisinau calendar days", () => {
    // 23:30 Chisinau on 11.12 (UTC+2) is yesterday, 00:30 on 12.12 is today.
    expect(chisinauDaysBetween(new Date("2026-12-11T21:30:00Z"), now)).toBe(1);
    expect(chisinauDaysBetween(new Date("2026-12-11T22:30:00Z"), now)).toBe(0);
  });

  it("labels days, months and years in the UI language", () => {
    expect(lastOrderRelative("2026-12-12T08:00:00Z", now, "ru").label).toBe("сегодня");
    expect(lastOrderRelative("2026-12-09T08:00:00Z", now, "ru").label).toBe("3 дня назад");
    expect(lastOrderRelative("2026-10-10T08:00:00Z", now, "ru").label).toBe("2 мес. назад");
    expect(lastOrderRelative("2026-12-11T08:00:00Z", now, "en").label).toBe("yesterday");
    expect(lastOrderRelative("2024-12-01T08:00:00Z", now, "en").label).toBe("2 yr. ago");
  });

  it("marks clients without an order for more than 90 days as sleeping", () => {
    expect(lastOrderRelative("2026-09-13T08:00:00Z", now, "ru")).toMatchObject({ days: 90, sleeping: false });
    expect(lastOrderRelative("2026-09-12T08:00:00Z", now, "ru")).toMatchObject({ days: 91, sleeping: true });
  });
});

describe("lastOrderRelative weeks and months", () => {
  const now = new Date("2026-12-12T10:00:00Z");
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
  it("days under two weeks, weeks up to 44 days, then months rounded to the nearest", () => {
    expect(lastOrderRelative(ago(13), now, "ru").label).toBe("13 дней назад");
    expect(lastOrderRelative(ago(14), now, "ru").label).toBe("2 нед. назад");
    expect(lastOrderRelative(ago(42), now, "ru").label).toBe("6 нед. назад");
    expect(lastOrderRelative(ago(51), now, "ru").label).toBe("2 мес. назад");
    expect(lastOrderRelative(ago(80), now, "ru").label).toBe("3 мес. назад");
    expect(lastOrderRelative(ago(400), now, "ru").label).toBe("1 г. назад");
  });
});

describe("isLegalKind", () => {
  it("ignores case", () => {
    expect(isLegalKind("LEGAL")).toBe(true);
    expect(isLegalKind("legal")).toBe(true);
    expect(isLegalKind("INDIVIDUAL")).toBe(false);
    expect(isLegalKind(null)).toBe(false);
  });
});

describe("escapeLikePattern", () => {
  it("escapes LIKE wildcards and the backslash, leaves the rest", () => {
    expect(escapeLikePattern("%")).toBe("\\%");
    expect(escapeLikePattern("a_b")).toBe("a\\_b");
    expect(escapeLikePattern("50%_off\\x")).toBe("50\\%\\_off\\\\x");
    expect(escapeLikePattern("S.R.L. «Ion»")).toBe("S.R.L. «Ion»");
  });
});

describe("kind param", () => {
  it("accepts any case", () => {
    expect(parseClientsListParams(new URLSearchParams("kind=legal")).kind).toBe("LEGAL");
    expect(parseClientsListParams(new URLSearchParams("kind=Individual")).kind).toBe("INDIVIDUAL");
    expect(parseClientsListParams(new URLSearchParams("kind=person")).kind).toBe("");
  });
});

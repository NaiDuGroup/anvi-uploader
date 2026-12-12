import { describe, expect, it } from "vitest";
import { orderNumberFromSearch, orderSearchSql } from "./orderSearchSql";
import {
  normalizePhoneDigits,
  PHONE_LOCAL_SQL_PREFIX,
  phoneQueryDigits,
  stripMoldovaPrefix,
} from "./phoneNormalize";

const likeOn = (subject: string, pattern: unknown) =>
  typeof pattern === "string" && subject.includes(pattern.replace(/^%|%$/g, ""));
const localOf = (digits: string) => digits.replace(new RegExp(PHONE_LOCAL_SQL_PREFIX), "");

/** JS twin of the SQL: does `phone` match the LIKE patterns the filter builds? */
function sqlMatches(rawSearch: string, phone: string, orderNumber: number): boolean {
  const sql = orderSearchSql(rawSearch);
  const text = sql.sql;
  const values = [...sql.values];
  const digits = normalizePhoneDigits(phone);
  // Values follow the order of the terms in the SQL text.
  let i = 0;
  let hit: boolean;
  if (!text.includes(" AND (")) {
    hit = likeOn(phone, values[i++]);
  } else {
    // (digits guard AND (plain OR digits [OR local])) — guard first.
    const guard = likeOn(digits, values[i++]);
    let arms = likeOn(phone, values[i++]);
    arms = likeOn(digits, values[i++]) || arms;
    if (text.includes("regexp_replace(regexp_replace")) {
      i++; // the prefix regex parameter
      arms = likeOn(localOf(digits), values[i++]) || arms;
    }
    hit = guard && arms;
  }
  if (text.includes("order_number")) hit = values[i++] === orderNumber || hit;
  return hit;
}

/** The filter before the digits guard was added (plain OR digits OR local OR number). */
function oldMatches(rawSearch: string, phone: string, orderNumber: number): boolean {
  const search = rawSearch.trim();
  const digits = normalizePhoneDigits(phone);
  let hit = phone.includes(search);
  const q = phoneQueryDigits(search);
  if (q) {
    hit ||= digits.includes(q);
    const local = stripMoldovaPrefix(q);
    if (local !== q && local.length >= 3) hit ||= localOf(digits).includes(local);
  }
  const n = orderNumberFromSearch(search);
  if (n != null) hit ||= n === orderNumber;
  return hit;
}

describe("orderSearchSql", () => {
  const stored = "+373 68 900 999";

  it("finds a phone however the spaces and prefix are typed", () => {
    for (const q of ["+373 68 900999", "+37368900999", "37368900999", "068900999", "68900999", "068 900 999", "900999", "(068) 900-999"]) {
      expect(sqlMatches(q, stored, 1), q).toBe(true);
      expect(sqlMatches(q, "068900999", 1), q).toBe(true);
      expect(sqlMatches(q, "68 900 999", 1), q).toBe(true);
    }
  });

  it("does not match a different number", () => {
    expect(sqlMatches("068900998", stored, 1)).toBe(false);
    expect(sqlMatches("+373 69 900 999", stored, 1)).toBe(false);
  });

  it("still finds the order number, with or without #", () => {
    expect(sqlMatches("10300", "+373 60 000 000", 10300)).toBe(true);
    expect(sqlMatches("#10300", "+373 60 000 000", 10300)).toBe(true);
    expect(sqlMatches("#10300", "+373 60 000 000", 10301)).toBe(false);
  });

  it("keeps the plain text match for non-phone queries", () => {
    const sql = orderSearchSql("abc");
    expect(sql.sql).not.toContain("regexp_replace");
    expect(sql.values).toEqual(["%abc%"]);
  });

  it("matches exactly the same phones as before the index-friendly guard", () => {
    const phones = [
      "+373 68 900 999", "068900999", "68 900 999", "+37369000101", "37373000", "0373 111",
      "000000001", "+40 721 000 373", "(022) 23-45-67", "373", "0", "abc 123", "10300", "",
    ];
    const queries = [
      "373", "3730", "37300", "0373", "03730", "000", "0000001", "+373", "+373 68", "068 9",
      "900999", "37368900999", "(022) 23", "23-45-67", "10300", "#10300", "73 1", "721 000 373",
      "373111", "0373111", "abc", "a", "12",
    ];
    for (const q of queries) {
      for (const p of phones) {
        for (const n of [1, 10300]) {
          expect(sqlMatches(q, p, n), `${q} vs ${p} #${n}`).toBe(oldMatches(q, p, n));
        }
      }
    }
  });

  it("puts the digits guard in front of a phone-like query", () => {
    const sql = orderSearchSql("068 900 999");
    expect(sql.sql.startsWith("AND (regexp_replace(phone")).toBe(true);
    expect(sql.values[0]).toBe("%68900999%");
  });

  it("is empty for an empty query", () => {
    expect(orderSearchSql("   ").sql).toBe("");
  });
});

describe("orderNumberFromSearch", () => {
  it("reads plain and # numbers, rejects text and overflow", () => {
    expect(orderNumberFromSearch("10300")).toBe(10300);
    expect(orderNumberFromSearch("#10300")).toBe(10300);
    expect(orderNumberFromSearch("# 10300")).toBe(10300);
    expect(orderNumberFromSearch("Ion")).toBeNull();
    expect(orderNumberFromSearch("37368900999")).toBeNull();
  });
});

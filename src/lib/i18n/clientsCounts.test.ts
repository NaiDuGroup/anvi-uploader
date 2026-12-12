import { describe, expect, it } from "vitest";
import { ru } from "./ru";
import { ro } from "./ro";
import { en } from "./en";

describe("clientsUnpaidOrdersBadge plurals", () => {
  it("ru: 1, 21, 101 singular; 11, 111 and the rest plural", () => {
    const f = ru.admin.clientsUnpaidOrdersBadge;
    expect([1, 21, 101, 11, 111, 2, 5, 22].map(f)).toEqual([
      "1 неоплаченный",
      "21 неоплаченный",
      "101 неоплаченный",
      "11 неоплаченных",
      "111 неоплаченных",
      "2 неоплаченных",
      "5 неоплаченных",
      "22 неоплаченных",
    ]);
  });

  it("ro: «de» from 20 on", () => {
    const f = ro.admin.clientsUnpaidOrdersBadge;
    expect([1, 2, 19, 20, 21, 100, 101, 119, 120].map(f)).toEqual([
      "1 neachitată",
      "2 neachitate",
      "19 neachitate",
      "20 de neachitate",
      "21 de neachitate",
      "100 de neachitate",
      "101 neachitate",
      "119 neachitate",
      "120 de neachitate",
    ]);
  });

  it("en", () => {
    expect([1, 21].map(en.admin.clientsUnpaidOrdersBadge)).toEqual(["1 unpaid", "21 unpaid"]);
  });
});

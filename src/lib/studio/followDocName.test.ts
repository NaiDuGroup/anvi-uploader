import { describe, expect, it } from "vitest";
import { followDocName, type NameBeside } from "./personalise";

/** «Дизайн» opened by «Назад» while the design still had «Анна»; «Мария» was typed on «Оформление» a moment before. */
const opened: NameBeside = { seen: "Анна", take: "Анна", before: "Анна" };

describe("the name field of «Дизайн» follows the design", () => {
  it("nothing new: no change", () => {
    expect(followDocName(opened, "Анна", "Анна")).toBeNull();
    expect(followDocName(opened, "Анна", "Ион")).toBeNull();
  });
  it("the name typed on «Оформление» arrives after the step opened: the field takes it", () => {
    expect(followDocName(opened, "Мария", "Анна")).toEqual({ seen: "Мария", take: "Мария", before: "Мария" });
  });
  it("wiped out there: the field is empty too", () => {
    expect(followDocName(opened, "", "Анна")).toEqual({ seen: "", take: "", before: "" });
  });
  it("the customer already types here: that stays, and replaces the design's new name", () => {
    expect(followDocName(opened, "Мария", "Ион")).toEqual({ seen: "Мария", take: "Анна", before: "Мария" });
  });
  it("a design without a place for a name leaves the field alone", () => {
    expect(followDocName(opened, null, "Анна")).toEqual({ seen: null, take: null, before: "Анна" });
    expect(followDocName({ seen: null, take: null, before: "" }, "Мария", "")).toEqual({ seen: "Мария", take: "Мария", before: "Мария" });
  });
});

import { describe, expect, it } from "vitest";
import { parseSavedBoardSections } from "./savedSectionFilter";

describe("parseSavedBoardSections", () => {
  it("reads the current list and drops unknown keys", () => {
    expect(parseSavedBoardSections("dtf_apparel,bogus", null)).toEqual(["dtf_apparel"]);
    expect(parseSavedBoardSections("uv_print", "uv_print")).toEqual(["uv_print"]);
  });

  it("treats an empty current list as no filter", () => {
    expect(parseSavedBoardSections("", "uv_print")).toEqual([]);
    expect(parseSavedBoardSections(null, null)).toEqual([]);
  });

  it("a saved UV-DTF filter now means the one «UV» section (2026-12-17)", () => {
    expect(parseSavedBoardSections("uv_dtf", null)).toEqual(["uv_print"]);
    expect(parseSavedBoardSections("uv_dtf,dtf_apparel,bogus", null)).toEqual(["uv_print", "dtf_apparel"]);
    expect(parseSavedBoardSections("uv_print,uv_dtf", null)).toEqual(["uv_print"]);
    expect(parseSavedBoardSections("uv_dtf,notebook,pen", null)).toEqual(["uv_print"]);
  });

  it("reads a legacy filter the same way", () => {
    expect(parseSavedBoardSections(null, "dtf_apparel,uv_print")).toEqual(["dtf_apparel", "uv_print"]);
    expect(parseSavedBoardSections(null, "dtf_apparel")).toEqual(["dtf_apparel"]);
    expect(parseSavedBoardSections(null, "uv_dtf")).toEqual(["uv_print"]);
    // An old mug filter: mugs are now in «Сублимация».
    expect(parseSavedBoardSections(null, "mug")).toEqual(["sublimation_print"]);
  });

  it("a saved notebook / pen / mug filter follows them into UV / sublimation", () => {
    expect(parseSavedBoardSections("notebook,mug", null)).toEqual(["uv_print", "sublimation_print"]);
    expect(parseSavedBoardSections("uv_print,notebook", null)).toEqual(["uv_print"]);
    expect(parseSavedBoardSections("pen", null)).toEqual(["uv_print"]);
  });
});

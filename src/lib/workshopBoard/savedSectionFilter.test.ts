import { describe, expect, it } from "vitest";
import { parseSavedBoardSections } from "./savedSectionFilter";

describe("parseSavedBoardSections", () => {
  it("reads the current list, UV-DTF included, and drops unknown keys", () => {
    expect(parseSavedBoardSections("uv_dtf,dtf_apparel,bogus", null)).toEqual(["uv_dtf", "dtf_apparel"]);
    expect(parseSavedBoardSections("uv_print", "uv_print")).toEqual(["uv_print"]);
  });

  it("treats an empty current list as no filter", () => {
    expect(parseSavedBoardSections("", "uv_print")).toEqual([]);
    expect(parseSavedBoardSections(null, null)).toEqual([]);
  });

  it("keeps a legacy UV filter showing UV-DTF stickers too", () => {
    expect(parseSavedBoardSections(null, "dtf_apparel,uv_print")).toEqual(["dtf_apparel", "uv_print", "uv_dtf"]);
    expect(parseSavedBoardSections(null, "dtf_apparel")).toEqual(["dtf_apparel"]);
    // An old mug filter: mugs are now in «Сублимация».
    expect(parseSavedBoardSections(null, "mug")).toEqual(["sublimation_print"]);
  });

  it("a saved notebook / pen / mug filter follows them into UV print / sublimation", () => {
    expect(parseSavedBoardSections("notebook,mug", null)).toEqual(["uv_print", "sublimation_print"]);
    expect(parseSavedBoardSections("uv_print,notebook", null)).toEqual(["uv_print"]);
    expect(parseSavedBoardSections("pen", null)).toEqual(["uv_print"]);
  });
});

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CLEAN_FILE_REPORT, type PrintCleanStrength } from "@/lib/printClean/cleanAlpha";
import { printCleanDict } from "@/lib/i18n/printClean";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { PrintCleanResultNote } from "./PrintCleanParts";

const copy = printCleanDict(useLanguageStore.getState().locale);
const note = (strength: PrintCleanStrength): string =>
  renderToStaticMarkup(createElement(PrintCleanResultNote, { report: { ...CLEAN_FILE_REPORT, semiTransparent: true, ghosts: true }, strength }));

describe("a file whose only finding is faint spots around the artwork", () => {
  it("says so instead of «nothing found»", () => {
    expect(note("normal")).toContain(copy.resultGhosts);
    expect(note("normal")).not.toContain(copy.resultNothing);
  });

  it("the weak cleanup leaves them, and «off» prints the file as it came", () => {
    expect(note("weak")).toContain(copy.resultGhostsKept);
    expect(note("weak")).toContain("amber");
    expect(note("off")).toContain(copy.resultOff);
    expect(note("off")).toContain("amber");
  });
});

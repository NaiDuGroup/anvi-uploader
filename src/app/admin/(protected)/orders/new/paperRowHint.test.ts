import { describe, expect, it } from "vitest";
import { paperRowHint } from "./paperRowHint";

const row = {
  productType: "paper_print",
  dealerMode: true,
  untyped: false,
  inGiftSet: false,
  priced: false,
  hasSuggestion: false,
  suggestionDismissed: false,
};

describe("paperRowHint (one hint per paper row)", () => {
  it("dealer: the general hint, unless a specific suggestion wins", () => {
    expect(paperRowHint(row)).toBe("notPaper");
    expect(paperRowHint({ ...row, hasSuggestion: true })).toBe("type");
    expect(paperRowHint({ ...row, hasSuggestion: true, suggestionDismissed: true })).toBe("notPaper");
  });

  it("nothing on a studio-priced line, an untyped row or another type", () => {
    expect(paperRowHint({ ...row, priced: true })).toBeNull();
    expect(paperRowHint({ ...row, priced: true, hasSuggestion: true })).toBeNull();
    expect(paperRowHint({ ...row, untyped: true, hasSuggestion: true })).toBeNull();
    expect(paperRowHint({ ...row, productType: "flyer" })).toBeNull();
  });

  it("staff: only the specific suggestion, priced or not, as before", () => {
    expect(paperRowHint({ ...row, dealerMode: false })).toBeNull();
    expect(paperRowHint({ ...row, dealerMode: false, priced: true, hasSuggestion: true })).toBe("type");
  });
});

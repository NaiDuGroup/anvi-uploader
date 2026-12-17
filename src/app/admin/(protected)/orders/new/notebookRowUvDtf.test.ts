import { describe, expect, it } from "vitest";
import { notebookRowUvDtf } from "./notebookRowUvDtf";

const V = "11111111-1111-4111-8111-111111111111";
const W = "22222222-2222-4222-8222-222222222222";

describe("notebookRowUvDtf (wizard label = board label)", () => {
  const cardNowDirect = [{ id: V, printNorms: { transfer: false } }, { id: W, printNorms: { transfer: true } }];

  it("an edited line with the same notebook follows its saved snapshot, not today's card", () => {
    expect(notebookRowUvDtf({ notebookProductSnapshot: { id: V, uvDtf: true } }, V, cardNowDirect)).toBe(true);
    expect(notebookRowUvDtf({ notebookProductSnapshot: { id: W } }, W, cardNowDirect)).toBe(false);
  });

  it("a new row, or another notebook picked, follows the stock card", () => {
    expect(notebookRowUvDtf({}, W, cardNowDirect)).toBe(true);
    expect(notebookRowUvDtf({ notebookProductSnapshot: null }, V, cardNowDirect)).toBe(false);
    expect(notebookRowUvDtf({ notebookProductSnapshot: { id: V, uvDtf: true } }, W, cardNowDirect)).toBe(true);
    expect(notebookRowUvDtf({ notebookProductSnapshot: { id: W, uvDtf: true } }, V, cardNowDirect)).toBe(false);
    expect(notebookRowUvDtf({}, null, cardNowDirect)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import {
  afterSend,
  EMPTY_DRAFT,
  hasUnsent,
  isIdleDraft,
  joinDraftTexts,
  openingLine,
  type ComposerDraft,
  type DraftReply,
} from "./composerDrafts";

const draft = (d: Partial<ComposerDraft>): ComposerDraft => ({ ...EMPTY_DRAFT, ...d });
const reply = (orderLineId: string | null): DraftReply => ({ id: "c1", userId: "u", userName: "Виктор", snippet: "…", orderLineId });
const edit = (text: string, orderLineId: string | null = null) => ({ id: "c2", text, original: "было", orderLineId });

describe("what counts as unsent", () => {
  it("a text, a photo, an answer, a changed comment; not an opened but untouched edit", () => {
    expect(hasUnsent(undefined)).toBe(false);
    expect(hasUnsent(draft({ text: "  " }))).toBe(false);
    expect(hasUnsent(draft({ text: "а" }))).toBe(true);
    expect(hasUnsent(draft({ reply: reply(null) }))).toBe(true);
    expect(hasUnsent(draft({ edit: edit("было") }))).toBe(false);
    expect(hasUnsent(draft({ edit: edit("стало") }))).toBe(true);
    expect(isIdleDraft(EMPTY_DRAFT)).toBe(true);
    expect(isIdleDraft(draft({ sending: true }))).toBe(false);
  });
});

describe("the thread a kept draft opens on", () => {
  it("asked for the draft's own line: that line; for another one: «Весь заказ», which shows both", () => {
    const d = draft({ text: "а", lineId: "l1" });
    expect(openingLine(d, "l1")).toBe("l1");
    expect(openingLine(d, "l2")).toBeNull();
    expect(openingLine(d, null)).toBeNull();
    expect(openingLine(undefined, "l2")).toBe("l2");
    expect(openingLine(draft({ lineId: "l1" }), "l2")).toBe("l2");
  });
  it("an answer and a changed comment belong to their message's line", () => {
    expect(openingLine(draft({ text: "а", lineId: "l1", reply: reply("l2") }), "l2")).toBe("l2");
    expect(openingLine(draft({ edit: edit("стало", "l3") }), "l2")).toBeNull();
  });
});

describe("after the server took the message", () => {
  it("only what was sent goes; a text typed meanwhile stays", () => {
    const sent = { text: "готово", replyId: "c1" };
    expect(isIdleDraft(afterSend(draft({ text: "готово", reply: reply(null), sending: true }), sent))).toBe(true);
    expect(afterSend(draft({ text: "готово, и ещё", sending: true }), sent)).toMatchObject({ text: "готово, и ещё", sending: false });
  });
});

it("a moved text goes after what is already written", () => {
  expect(joinDraftTexts("", " привет ")).toBe("привет");
  expect(joinDraftTexts("было", "ещё")).toBe("было ещё");
});

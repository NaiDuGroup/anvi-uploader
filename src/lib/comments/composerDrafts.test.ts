import { describe, expect, it } from "vitest";
import {
  afterEditSaved,
  afterSend,
  EMPTY_DRAFT,
  hasUnsent,
  isIdleDraft,
  joinDraftTexts,
  isTooLong,
  MESSAGE_MAX_CHARS,
  openingLine,
  sendFailed,
  startSend,
  withLiveTargets,
  type ComposerDraft,
  type DraftReply,
} from "./composerDrafts";
import type { PhotoDraft } from "@/components/discussions/photoDraftActions";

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
    expect(isIdleDraft(startSend(draft({ text: "а" }), null))).toBe(false);
    expect(hasUnsent(startSend(draft({ text: "а" }), null))).toBe(false);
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

const photo = (localId: string): PhotoDraft => ({ localId, previewUrl: "", fileName: localId, status: "done", progress: 1 });

describe("a message on its way", () => {
  const start = (d: Partial<ComposerDraft>, lineId: string | null = null) => {
    const sent = startSend(draft(d), lineId);
    return { d: sent, out: sent.sending! };
  };
  it("the composer is empty at once; what is typed meanwhile is the next message, whatever it looks like", () => {
    const { d, out } = start({ text: "ок", reply: reply("l1"), photos: [photo("a")], lineId: "l1" }, "l1");
    expect(d).toMatchObject({ text: "", reply: null, photos: [], lineId: undefined });
    expect(isIdleDraft(afterSend(d, out))).toBe(true);
    for (const typed of ["около пяти", "Когда", "ок", "ок и ещё"]) expect(afterSend({ ...d, text: typed }, out).text).toBe(typed);
  });
  it("refused: everything comes back, before what was typed since", () => {
    const { d, out } = start({ text: "ок ", reply: reply("l1"), photos: [photo("a")] }, "l1");
    expect(sendFailed(d, out)).toMatchObject({ text: "ок ", reply: { id: "c1" }, lineId: "l1", photos: [{ localId: "a" }], sending: null });
    const typed = { ...d, text: "около пяти", photos: [photo("b")], lineId: "l2" };
    expect(sendFailed(typed, out)).toMatchObject({ text: "ок около пяти", lineId: "l1", photos: [{ localId: "a" }, { localId: "b" }] });
    expect(sendFailed(typed, out, { photosGone: true }).photos.map((p) => p.localId)).toEqual(["b"]);
  });
  it("an answer about a message this draft does not know changes nothing (another user signed in)", () => {
    const { out } = start({ text: "чужое" });
    const mine = draft({ text: "моё" });
    expect(sendFailed(mine, out)).toBe(mine);
    expect(afterSend(mine, out)).toBe(mine);
  });
});

describe("after the server took a changed comment", () => {
  it("a saved edit closes; what was typed after Enter stays an open, unsaved one", () => {
    const d = draft({ edit: edit("стало и ещё") });
    expect(afterEditSaved(draft({ edit: edit("стало ") }), "c2", "стало ", "стало").edit).toBeNull();
    const kept = afterEditSaved(d, "c2", "стало", "стало");
    expect(kept.edit).toMatchObject({ text: "стало и ещё", original: "стало" });
    expect(hasUnsent(kept)).toBe(true);
    expect(afterEditSaved(d, "another", "стало", "стало")).toBe(d);
  });
});

describe("what the draft points at was deleted", () => {
  const comments = new Set(["c1", "c2"]);
  const lines = new Set(["l1", "l2"]);
  it("all alive: the same draft", () => {
    const d = draft({ text: "а", lineId: "l1", reply: reply("l2"), edit: edit("стало", "l1") });
    expect(withLiveTargets(d, comments, lines)).toBe(d);
  });
  it("a deleted line: the whole order", () => {
    expect(withLiveTargets(draft({ text: "а", lineId: "gone" }), comments, lines)).toMatchObject({ text: "а", lineId: null });
  });
  it("a deleted answered comment: a plain message of its thread", () => {
    const d = draft({ text: "а", lineId: null, reply: reply("l2") });
    expect(withLiveTargets(d, new Set(), lines)).toMatchObject({ text: "а", reply: null, lineId: "l2" });
    expect(withLiveTargets(d, new Set(), new Set())).toMatchObject({ text: "а", reply: null, lineId: null });
  });
  it("a deleted comment under change: the changed text goes to the composer, an untouched one just closes", () => {
    expect(withLiveTargets(draft({ edit: edit("стало", "l1") }), new Set(), lines)).toMatchObject({ text: "стало", edit: null, lineId: "l1" });
    expect(withLiveTargets(draft({ text: "а", lineId: "l2", edit: edit("стало", "l1") }), new Set(), lines)).toMatchObject({
      text: "а стало",
      lineId: "l2",
    });
    expect(isIdleDraft(withLiveTargets(draft({ edit: edit("было") }), new Set(), lines))).toBe(true);
  });
});

it("the limit is the server's: counted without the spaces around", () => {
  expect(isTooLong(` ${"а".repeat(MESSAGE_MAX_CHARS)} `)).toBe(false);
  expect(isTooLong("а".repeat(MESSAGE_MAX_CHARS + 1))).toBe(true);
});

it("a moved text goes after what is already written", () => {
  expect(joinDraftTexts("", " привет ")).toBe("привет");
  expect(joinDraftTexts("было", "ещё")).toBe("было ещё");
});

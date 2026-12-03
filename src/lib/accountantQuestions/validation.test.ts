import { describe, expect, it } from "vitest";
import { ACCOUNTANT_QUESTION_LABELS } from "./labels";
import { MAX_BULK, decideQuestionPatch, messageSchema, parseCreateBody } from "./validation";

const NOW = new Date("2026-12-03T10:00:00Z");
const OPEN = { status: "open", options: ["Провести как оплату", "Вернуть деньги"], answerOption: null };

const patch = (role: string, body: unknown, question: { status: string; options: string[]; answerOption?: string | null } = OPEN) =>
  decideQuestionPatch({ role, userId: "u1", question, body, now: NOW });

const valid = {
  title: "Платёж от другой фирмы",
  situation: "05.11 пришло 1 200 MDL от ООО «Б», счёт выставлен ООО «А».",
  question: "Как провести?",
  options: ["Провести как оплату", " Вернуть деньги ", "", "Провести как оплату"],
  counterpartyIdno: "1003600000000",
  amount: "1 200,50",
};

describe("create validation", () => {
  it("accepts one object and cleans options / amount", () => {
    const r = parseCreateBody(valid);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.bulk).toBe(false);
    expect(r.items[0]).toMatchObject({
      options: ["Провести как оплату", "Вернуть деньги"],
      amount: "1200.50",
      counterpartyIdno: "1003600000000",
      counterpartyName: null,
      bankTransactionId: null,
    });
  });

  it("accepts an array (bulk) and reports the failing index", () => {
    const ok = parseCreateBody([valid, { ...valid, options: [] }]);
    expect(ok.ok && ok.bulk && ok.items.length).toBe(2);
    const bad = parseCreateBody([valid, { ...valid, title: "" }]);
    expect(bad).toMatchObject({ ok: false, error: "Validation failed at index 1" });
  });

  it("rejects empty / oversized bulk, unknown keys, bad IDNO, bad amount, reserved option", () => {
    expect(parseCreateBody([]).ok).toBe(false);
    expect(parseCreateBody(Array.from({ length: MAX_BULK + 1 }, () => valid)).ok).toBe(false);
    expect(parseCreateBody({ ...valid, status: "done" }).ok).toBe(false);
    expect(parseCreateBody({ ...valid, createdById: "x" }).ok).toBe(false);
    expect(parseCreateBody({ ...valid, counterpartyIdno: "12 34" }).ok).toBe(false);
    expect(parseCreateBody({ ...valid, amount: "abc" }).ok).toBe(false);
    expect(parseCreateBody({ ...valid, options: ["other"] }).ok).toBe(false);
    expect(parseCreateBody({ ...valid, situation: "   " }).ok).toBe(false);
    expect(parseCreateBody(null).ok).toBe(false);
  });

  it("message text is required and bounded", () => {
    expect(messageSchema.safeParse({ text: "  ok " }).data).toEqual({ text: "ok" });
    expect(messageSchema.safeParse({ text: " " }).success).toBe(false);
    expect(messageSchema.safeParse({ text: "x".repeat(5001) }).success).toBe(false);
    expect(messageSchema.safeParse({ text: "x", authorId: "y" }).success).toBe(false);
  });
});

describe("PATCH permission matrix", () => {
  it("accountant: picks an option → answered, with an optional comment", () => {
    const r = patch("accountant", { answerOption: "Вернуть деньги", message: "  по письму  " });
    expect(r).toEqual({
      ok: true,
      update: { answerOption: "Вернуть деньги", answeredById: "u1", answeredAt: NOW, status: "answered" },
      message: "по письму",
    });
  });

  it("accountant: may change the answer while not closed", () => {
    const r = patch("accountant", { answerOption: "Провести как оплату" }, { ...OPEN, status: "answered", answerOption: "Вернуть деньги" });
    expect(r.ok).toBe(true);
  });

  it("accountant: «other» needs a comment; unknown option refused", () => {
    expect(patch("accountant", { answerOption: "other" })).toMatchObject({ ok: false, status: 400 });
    expect(patch("accountant", { answerOption: "other", message: "иначе" })).toMatchObject({ ok: true });
    expect(patch("accountant", { answerOption: "Списать" })).toMatchObject({ ok: false, status: 400 });
  });

  it("accountant: cannot touch anything else", () => {
    for (const body of [
      { status: "done", resolutionNote: "x" },
      { status: "cancelled" },
      { title: "new" },
      { options: ["a"] },
      { answerOption: "Вернуть деньги", status: "done" },
      { answerOption: "Вернуть деньги", answeredById: "someone" },
      { resolutionNote: "x" },
    ]) {
      expect(patch("accountant", body), JSON.stringify(body)).toMatchObject({ ok: false, status: 403 });
    }
  });

  it("accountant: cannot answer a closed question", () => {
    for (const status of ["done", "cancelled"]) {
      expect(patch("accountant", { answerOption: "Вернуть деньги" }, { ...OPEN, status })).toMatchObject({ ok: false, status: 409 });
    }
  });

  it("staff: «done» needs a note and stamps who/when", () => {
    expect(patch("superadmin", { status: "done" })).toMatchObject({ ok: false, status: 400 });
    expect(patch("superadmin", { status: "done", resolutionNote: "  " })).toMatchObject({ ok: false, status: 400 });
    expect(patch("superadmin", { status: "done", resolutionNote: "Провели" }, { ...OPEN, status: "answered" })).toEqual({
      ok: true,
      update: { status: "done", resolutionNote: "Провели", resolvedById: "u1", resolvedAt: NOW },
      message: null,
    });
  });

  it("staff: cancel (note optional) and reopen", () => {
    expect(patch("admin", { status: "cancelled" })).toMatchObject({
      ok: true,
      update: { status: "cancelled", resolvedById: "u1", resolvedAt: NOW },
    });
    expect(patch("superadmin", { status: "open" }, { ...OPEN, status: "done" })).toMatchObject({
      ok: true,
      update: { status: "open", resolvedById: null, resolvedAt: null },
    });
    expect(patch("superadmin", { status: "open" }, { ...OPEN, status: "cancelled", answerOption: "Вернуть деньги" })).toMatchObject({
      ok: true,
      update: { status: "answered" },
    });
  });

  it("staff: edits fields; cannot answer for the accountant or set «answered»", () => {
    expect(patch("superadmin", { title: " Новое ", amount: null, options: ["a", "a", "b"] })).toEqual({
      ok: true,
      update: { title: "Новое", amount: null, options: ["a", "b"] },
      message: null,
    });
    expect(patch("superadmin", { answerOption: "Вернуть деньги" })).toMatchObject({ ok: false, status: 403 });
    expect(patch("superadmin", { message: "x" })).toMatchObject({ ok: false, status: 403 });
    expect(patch("superadmin", { status: "answered" })).toMatchObject({ ok: false, status: 400 });
    expect(patch("superadmin", { answeredById: "x" })).toMatchObject({ ok: false, status: 400 });
    expect(patch("superadmin", {})).toMatchObject({ ok: false, status: 400 });
    expect(patch("superadmin", [])).toMatchObject({ ok: false, status: 400 });
  });

  it("everyone else is refused", () => {
    for (const role of ["workshop", "customer", "dealer", ""]) {
      expect(patch(role, { status: "cancelled" })).toMatchObject({ ok: false, status: 403 });
      expect(patch(role, { answerOption: "Вернуть деньги" })).toMatchObject({ ok: false, status: 403 });
    }
  });
});

describe("labels", () => {
  it("ro / en have every key ru has, and no Cyrillic", () => {
    const CYR = /[Ѐ-ӿ]/;
    const flat = (o: unknown, prefix = ""): Array<[string, string]> =>
      Object.entries(o as Record<string, unknown>).flatMap(([k, v]) =>
        typeof v === "string"
          ? [[`${prefix}${k}`, v] as [string, string]]
          : typeof v === "function"
            ? [[`${prefix}${k}`, String((v as (a: string, b: string) => string)("X", "01.01.2026"))] as [string, string]]
            : flat(v, `${prefix}${k}.`),
      );
    const ru = flat(ACCOUNTANT_QUESTION_LABELS.ru).map(([k]) => k);
    for (const locale of ["ro", "en"] as const) {
      const entries = flat(ACCOUNTANT_QUESTION_LABELS[locale]);
      expect(entries.map(([k]) => k)).toEqual(ru);
      for (const [k, v] of entries) {
        expect(v.trim(), `${locale}.${k}`).not.toBe("");
        expect(CYR.test(v), `${locale}.${k}`).toBe(false);
      }
    }
  });
});

import { describe, expect, it } from "vitest";
import {
  activeMentionQuery,
  filterMentionCandidates,
  insertMention,
  looksLikeInternalNote,
  mentionedIdsIn,
  mentionedNamesIn,
  replySnippet,
  resolveMentionUserIds,
  splitMentionSegments,
  textMentionsName,
  textMentionsWorkshop,
  type MentionCandidate,
} from "./mentions";
import { formatWait } from "./inboxEvents";

const staff: MentionCandidate[] = [
  { id: "anna", name: "Анна", role: "admin" },
  { id: "annap", name: "Анна Петрова", role: "superadmin" },
  { id: "ivan", name: "Иван", role: "workshop" },
  { id: "oleg", name: "Олег", role: "workshop" },
  { id: "acc", name: "Бухгалтер", role: "accountant" },
  { id: "cust", name: "Клиент", role: "customer" },
];

describe("textMentionsName", () => {
  it("matches @name as a whole word, case-insensitive", () => {
    expect(textMentionsName("@Анна проверь", "Анна")).toBe(true);
    expect(textMentionsName("привет, @анна!", "Анна")).toBe(true);
    expect(textMentionsName("(@Анна)", "Анна")).toBe(true);
  });
  it("ignores e-mails and longer words", () => {
    expect(textMentionsName("mail anna@Анна.md", "Анна")).toBe(false);
    expect(textMentionsName("@Аннаиван", "Анна")).toBe(false);
    expect(textMentionsName("Анна без собаки", "Анна")).toBe(false);
  });
  it("names with spaces and regex characters", () => {
    expect(textMentionsName("@Анна Петрова глянь", "Анна Петрова")).toBe(true);
    expect(textMentionsName("@a.b+c ok", "a.b+c")).toBe(true);
    expect(textMentionsName("@aXb+c ok", "a.b+c")).toBe(false);
  });
});

describe("resolveMentionUserIds", () => {
  it("keeps only staff still named in the text, never the author", () => {
    const ids = resolveMentionUserIds({
      text: "@Анна и @Иван, посмотрите",
      requestedIds: ["anna", "ivan", "oleg", "acc", "cust", "nope"],
      staff,
      authorId: "ivan",
    });
    expect(ids).toEqual(["anna"]);
  });
  it("customers and the accountant are never mentioned even when named", () => {
    expect(
      resolveMentionUserIds({
        text: "@Клиент @Бухгалтер",
        requestedIds: ["cust", "acc"],
        staff,
        authorId: "anna",
      }),
    ).toEqual([]);
  });
  it("@цех mentions every workshop user except the author", () => {
    expect(
      resolveMentionUserIds({ text: "@цех срочно", requestedIds: [], staff, authorId: "ivan" }),
    ).toEqual(["oleg"]);
    expect(textMentionsWorkshop("@atelier")).toBe(false);
    expect(textMentionsWorkshop("@workshop")).toBe(false);
    expect(textMentionsWorkshop("цех без @")).toBe(false);
  });
  it("a reply mentions the author of the original, not myself", () => {
    expect(
      resolveMentionUserIds({ text: "ок", requestedIds: [], staff, authorId: "anna", replyToUserId: "oleg" }),
    ).toEqual(["oleg"]);
    expect(
      resolveMentionUserIds({ text: "ок", requestedIds: [], staff, authorId: "anna", replyToUserId: "anna" }),
    ).toEqual([]);
    expect(
      resolveMentionUserIds({ text: "ок", requestedIds: [], staff, authorId: "anna", replyToUserId: "cust" }),
    ).toEqual([]);
  });
  it("a mention removed while editing drops out", () => {
    expect(
      resolveMentionUserIds({ text: "уже не нужно", requestedIds: ["anna"], staff, authorId: "ivan" }),
    ).toEqual([]);
  });
});

describe("longest name wins", () => {
  it("«@Анна Петрова» mentions only Анна Петрова, «@Анна» only Анна", () => {
    expect(
      resolveMentionUserIds({ text: "@Анна Петрова глянь", requestedIds: ["anna", "annap"], staff, authorId: "ivan" }),
    ).toEqual(["annap"]);
    expect(
      resolveMentionUserIds({ text: "@Анна глянь", requestedIds: ["anna", "annap"], staff, authorId: "ivan" }),
    ).toEqual(["anna"]);
    expect(
      resolveMentionUserIds({ text: "@Анна Петрова и @Анна", requestedIds: ["anna", "annap"], staff, authorId: "ivan" }),
    ).toEqual(["anna", "annap"]);
  });
  it("client-side ids use the same reading", () => {
    expect(mentionedIdsIn("@Анна Петрова привет", staff)).toEqual(["annap"]);
    expect(mentionedIdsIn("@анна, @Иван", staff)).toEqual(["anna", "ivan"]);
    expect(mentionedNamesIn("@Анна Петрова", ["Анна", "Анна Петрова"])).toEqual(new Set(["анна петрова"]));
  });
});

describe("splitMentionSegments", () => {
  it("chips names (longest first) and group tokens, keeps the rest as text", () => {
    const segs = splitMentionSegments("@Анна Петрова и @Анна, @цех: <b>x</b>", ["Анна", "Анна Петрова"]);
    expect(segs).toEqual([
      { kind: "mention", value: "@Анна Петрова" },
      { kind: "text", value: " и " },
      { kind: "mention", value: "@Анна" },
      { kind: "text", value: ", " },
      { kind: "mention", value: "@цех" },
      { kind: "text", value: ": <b>x</b>" },
    ]);
  });
  it("plain text and unknown @ stay text", () => {
    expect(splitMentionSegments("a@b @никто", ["Анна"])).toEqual([{ kind: "text", value: "a@b @никто" }]);
    expect(splitMentionSegments("", ["Анна"])).toEqual([]);
  });
});

describe("composer helpers", () => {
  it("activeMentionQuery finds the @query at the caret", () => {
    expect(activeMentionQuery("привет @Ан", 10)).toEqual({ start: 7, query: "Ан" });
    expect(activeMentionQuery("@", 1)).toEqual({ start: 0, query: "" });
    expect(activeMentionQuery("@Анна П", 7)).toEqual({ start: 0, query: "Анна П" });
    expect(activeMentionQuery("mail a@b", 8)).toBeNull();
    expect(activeMentionQuery("@Анна Петрова привет", 20)).toBeNull();
    expect(activeMentionQuery("нет собаки", 5)).toBeNull();
  });
  it("filterMentionCandidates matches any word start", () => {
    expect(filterMentionCandidates(staff, "пет").map((s) => s.id)).toEqual(["annap"]);
    expect(filterMentionCandidates(staff, "АН").map((s) => s.id)).toEqual(["anna", "annap"]);
    expect(filterMentionCandidates(staff, "", 2)).toHaveLength(2);
  });
  it("insertMention replaces the query and puts the caret after a space", () => {
    expect(insertMention("hi @Ан there", 3, 6, "Анна")).toEqual({ text: "hi @Анна there", caret: 9 });
    expect(insertMention("@", 0, 1, "цех")).toEqual({ text: "@цех ", caret: 5 });
  });
  it("replySnippet flattens and cuts", () => {
    expect(replySnippet("a\n\n b")).toBe("a b");
    expect(replySnippet("x".repeat(100))).toHaveLength(80);
  });
  it("formatWait", () => {
    const u = { d: "д", h: "ч", m: "мин" };
    expect(formatWait(10_000, u)).toBe("1 мин");
    expect(formatWait(3 * 3600_000 + 5, u)).toBe("3 ч");
    expect(formatWait(50 * 3600_000, u)).toBe("2 д");
  });
});

describe("looksLikeInternalNote («Чат с клиентом» guard)", () => {
  const staff = ["Иван", "Анна Петрова", "Vasili"];
  const warn: string[] = [
    "@Иван проверь файл перед печатью",
    "Готово, передайте @Анна Петрова",
    "Уточните у @Ивана тираж",
    "Спроси @Ивану",
    "@цех можно печатать",
    "Передайте @цеху, что срочно",
    "Готово, @ivan посмотри",
    "@Vasili check",
    "посмотри @vasili",
    "@workshop please",
    "ok @atelier",
    "(@Иван) глянь",
    "«@Анна» ответит",
    "  @кто-то",
    "@ пробел в начале",
    "@ИВАН ПРОВЕРЬ",
    "текст\n@Иван на новой строке",
    "Иван, @Анна знает",
    "пусть @цех глянет",
    "см. @anvi.md",
    "@",
  ];
  const ok: string[] = [
    "Здравствуйте! Макет готов, посмотрите, пожалуйста.",
    "Иван, ваш заказ готов",
    "пишите на office@anvi.md",
    "ivan@mail.md — наш e-mail",
    "5 лей @ штука",
    "10%@всем",
    "цена 3@5",
    "Иван@Анна без пробела",
    "",
    "   ",
    "Заказ #17958 готов",
  ];
  it.each(warn)("asks: %s", (text) => {
    expect(looksLikeInternalNote(text, staff)).toBe(true);
  });
  it.each(ok)("lets through: %s", (text) => {
    expect(looksLikeInternalNote(text, staff)).toBe(false);
  });
});

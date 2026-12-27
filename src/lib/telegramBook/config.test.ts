import { describe, expect, it } from "vitest";
import { bookBotSecret, bookBotStatus, bookChatId, parseBookUsers, secretMatches } from "./config";
import { addressRu, isGroupChatId } from "./types";

const SECRET = "abcdefghijklmnopqrstuvwxyz_0123456789-ABC";

describe("secretMatches", () => {
  it("equal → true; anything else → false", () => {
    expect(secretMatches(SECRET, SECRET)).toBe(true);
    expect(secretMatches(`${SECRET}x`, SECRET)).toBe(false);
    expect(secretMatches(SECRET.slice(0, -1) + "Z", SECRET)).toBe(false);
    expect(secretMatches("", SECRET)).toBe(false);
    expect(secretMatches(null, SECRET)).toBe(false);
    expect(secretMatches(SECRET, null)).toBe(false);
  });
});

describe("bookBotSecret", () => {
  it("needs 32+ chars of Telegram's charset", () => {
    expect(bookBotSecret({ TELEGRAM_BOOK_WEBHOOK_SECRET: SECRET })).toBe(SECRET);
    expect(bookBotSecret({ TELEGRAM_BOOK_WEBHOOK_SECRET: "short" })).toBeNull();
    expect(bookBotSecret({ TELEGRAM_BOOK_WEBHOOK_SECRET: `${SECRET}!` })).toBeNull();
    expect(bookBotSecret({})).toBeNull();
  });
});

describe("parseBookUsers", () => {
  it("id=Name list, «*» marks the owner, junk skipped, duplicates once", () => {
    expect(parseBookUsers("123456789=Анатолий*, 987654321=Виталий ,555=Ангелина,bad,555=Again, 42")).toEqual([
      { id: "123456789", name: "Анатолий", owner: true },
      { id: "987654321", name: "Виталий", owner: false },
      { id: "555", name: "Ангелина", owner: false },
      { id: "42", name: "id 42", owner: false },
    ]);
    expect(parseBookUsers(undefined)).toEqual([]);
  });

  it("status never carries the token or the secret", () => {
    const s = bookBotStatus({ TELEGRAM_BOOK_BOT_TOKEN: "123:SECRET-TOKEN", TELEGRAM_BOOK_WEBHOOK_SECRET: SECRET, TELEGRAM_BOOK_USERS: "1=A*" });
    expect(s).toEqual({
      hasToken: true,
      hasSecret: true,
      users: [{ id: "1", name: "A", owner: true }],
      groupChatId: null,
      webhookUrl: "https://print.anvi.md/api/telegram/book",
    });
    expect(JSON.stringify(s)).not.toContain("SECRET-TOKEN");
    expect(JSON.stringify(s)).not.toContain(SECRET);
  });
});

describe("group settings", () => {
  it("TELEGRAM_BOOK_CHAT_ID must be a negative id", () => {
    expect(bookChatId({ TELEGRAM_BOOK_CHAT_ID: " -1001234567890 " })).toBe("-1001234567890");
    expect(bookChatId({ TELEGRAM_BOOK_CHAT_ID: "1001234567890" })).toBeNull();
    expect(bookChatId({ TELEGRAM_BOOK_CHAT_ID: "-100abc" })).toBeNull();
    expect(bookChatId({})).toBeNull();
    expect(bookBotStatus({ TELEGRAM_BOOK_CHAT_ID: "-42" }).groupChatId).toBe("-42");
  });

  it("isGroupChatId / addressRu", () => {
    expect(isGroupChatId("-1001")).toBe(true);
    expect(isGroupChatId(200)).toBe(false);
    expect(addressRu("Виталий", "Что это?")).toBe("Виталий, что это?");
    expect(addressRu("Виталий", "IDNO неверный")).toBe("Виталий, IDNO неверный");
    expect(addressRu("Виталий", "✅ Проверено: x")).toBe("Виталий, ✅ Проверено: x");
  });
});

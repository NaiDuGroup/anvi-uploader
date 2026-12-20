import { describe, expect, it } from "vitest";
import { ru } from "./ru";
import { ro } from "./ro";
import { en } from "./en";

describe("cabinet new-message notices (texts)", () => {
  it("ru: «в N заказах» with the right case", () => {
    expect(ru.cabinet.newMessagesInOrders(2)).toBe("Новые сообщения в 2 заказах");
    expect(ru.cabinet.newMessagesInOrders(21)).toBe("Новые сообщения в 21 заказе");
    expect(ru.cabinet.newMessagesInOrders(11)).toBe("Новые сообщения в 11 заказах");
  });
  it("ro: «în N comenzi», «de» from 20", () => {
    expect(ro.cabinet.newMessagesInOrders(2)).toBe("Mesaje noi în 2 comenzi");
    expect(ro.cabinet.newMessagesInOrders(19)).toBe("Mesaje noi în 19 comenzi");
    expect(ro.cabinet.newMessagesInOrders(21)).toBe("Mesaje noi în 21 de comenzi");
    expect(ro.cabinet.newMessagesInOrders(101)).toBe("Mesaje noi în 101 comenzi");
    expect(ro.cabinet.newMessagesInOrders(100)).toBe("Mesaje noi în 100 de comenzi");
  });
  it("en + banner titles", () => {
    expect(en.cabinet.newMessagesInOrders(3)).toBe("New messages in 3 orders");
    expect(ru.cabinet.studioMessageBanner(1)).toBe("Новое сообщение от студии");
    expect(ru.cabinet.studioMessageBanner(3)).toBe("Новые сообщения от студии: 3");
  });
});

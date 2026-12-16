import { describe, expect, it } from "vitest";
import { dtfRu } from "@/lib/i18n/dtf/ru";
import { dtfEn } from "@/lib/i18n/dtf/en";
import {
  dtfClientLineHead,
  dtfClientLineOnShirt,
  dtfClientLineText,
  dtfLineZonePlaceText,
  isDtfFilmOnly,
} from "./dtfClientItem";

const ru = (facts: Parameters<typeof dtfClientLineText>[0]) => dtfClientLineText(facts, dtfRu.clientItem, dtfRu.placements);

describe("dtfClientLineText", () => {
  it("names the item and the place", () => {
    expect(
      ru({
        garmentSource: "client",
        clientMode: "apply",
        clientItemKind: "bottoms",
        zones: [{ placement: "other", placementNote: "Левая штанина спереди" }],
      }),
    ).toBe("Нанесение · Шорты / брюки · Левая штанина спереди");
  });

  it("says «место по согласованию» when no place is picked", () => {
    expect(ru({ garmentSource: "client", clientMode: "apply", zones: [{ placement: "other", unplaced: true }] })).toBe(
      "Нанесение · место по согласованию",
    );
    expect(
      ru({
        garmentSource: "client",
        clientItemKind: "top",
        zones: [{ placement: "front_mid" }, { placement: "other", unplaced: true }],
      }),
    ).toBe("Нанесение · Футболка / поло · Средний перед, место по согласованию");
  });

  it("uses the typed name of an «other» item", () => {
    expect(
      ru({
        garmentSource: "client",
        clientItemKind: "other",
        clientItemNote: "трусы",
        zones: [{ placement: "other", unplaced: true }],
      }),
    ).toBe("Нанесение · трусы · место по согласованию");
    expect(ru({ garmentSource: "client", clientItemKind: "other", zones: [{ placement: "back" }] })).toBe(
      "Нанесение · Другое изделие · Полная спина",
    );
  });

  it("says film only, without places", () => {
    const film = { garmentSource: "client" as const, clientMode: "film" as const, zones: [{ placement: "other" as const, unplaced: true }] };
    expect(ru(film)).toBe("Только плёнка · без пресса");
    expect(dtfClientLineText(film, dtfEn.clientItem, dtfEn.placements)).toBe("Film only · no press");
    expect(isDtfFilmOnly(film)).toBe(true);
    expect(dtfClientLineOnShirt(film)).toBe(false);
  });

  it("reads old client lines as pressing with their place, and skips stock lines", () => {
    expect(ru({ garmentSource: "client", zones: [{ placement: "front_mid" }] })).toBe("Нанесение · Средний перед");
    expect(dtfClientLineHead({ garmentSource: "client", zones: [] }, dtfRu.clientItem)).toBe("Нанесение");
    expect(ru({ garmentSource: "stock", clientMode: "film", zones: [] })).toBeNull();
    expect(dtfClientLineOnShirt({ garmentSource: "client" })).toBe(true);
    expect(dtfClientLineOnShirt({ garmentSource: "client", clientItemKind: "bag" })).toBe(false);
  });
});

describe("dtfLineZonePlaceText", () => {
  const place = (facts: { garmentSource: "client" | "stock"; clientMode?: "apply" | "film" }, zone: { placement: "other" | "back"; placementNote?: string; unplaced?: boolean }) =>
    dtfLineZonePlaceText(facts, zone, dtfRu.placements, dtfRu.clientItem.placeTbd);
  it("shows the note alone on new client lines, as before elsewhere", () => {
    expect(place({ garmentSource: "client", clientMode: "apply" }, { placement: "other", placementNote: "Карман" })).toBe("Карман");
    expect(place({ garmentSource: "client" }, { placement: "other", unplaced: true })).toBe("место по согласованию");
    expect(place({ garmentSource: "client" }, { placement: "other", placementNote: "манжета" })).toBe("Другое место: манжета");
    expect(place({ garmentSource: "stock" }, { placement: "back" })).toBe("Полная спина");
  });
});

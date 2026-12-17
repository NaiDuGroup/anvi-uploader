import { describe, expect, it } from "vitest";
import { ru } from "@/lib/i18n/ru";
import { uvDtfItemLabel } from "./uvDtfItemLabel";

const names = { ro: "Sticle", ru: "Бутылки", en: "Bottles" };

describe("uvDtfItemLabel (order wizard badge)", () => {
  it("names the item like the notebook row: «UV-DTF · Кружка»", () => {
    expect(uvDtfItemLabel({ categoryCode: "mugs", categoryNames: names }, ru, "ru")).toBe("UV-DTF · Кружка");
    expect(uvDtfItemLabel({ categoryCode: "notebooks", categoryNames: names }, ru, "ru")).toBe("UV-DTF · Блокнот");
    expect(uvDtfItemLabel({ categoryCode: "bottles", categoryNames: names }, ru, "ru")).toBe("UV-DTF · Бутылки");
    expect(uvDtfItemLabel(null, ru, "ru")).toBe("UV-DTF");
  });
});

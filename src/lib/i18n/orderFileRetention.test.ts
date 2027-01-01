import { describe, expect, it } from "vitest";
import { ru } from "./ru";
import { ro } from "./ro";
import { en } from "./en";
import { libraryRu } from "./library/ru";
import { libraryRo } from "./library/ro";
import { libraryEn } from "./library/en";

/** Order files are kept 6 months (`ORDER_FILE_LIFECYCLE_DAYS = 180`): no text may still promise 7 days. */
describe("order file retention texts", () => {
  const dicts = { ru, ro, en } as const;
  const sixMonths = { ru: "6 месяцев", ro: "6 luni", en: "6 months" } as const;

  for (const [lang, t] of Object.entries(dicts) as [keyof typeof dicts, (typeof dicts)[keyof typeof dicts]][]) {
    it(`${lang}: guest form, banner, modal, badge and success texts say 6 months`, () => {
      const texts = [
        t.walkInPrint.kept,
        t.upload.dataNotice,
        t.privacy.bannerText,
        t.privacy.modalBody,
        t.privacy.retentionBadge,
        t.privacy.successReminder,
        t.workshopBatches.historyEmpty,
        t.workshopBatches.historyDeleteConfirm,
      ];
      for (const text of texts) {
        expect(text).toContain(sixMonths[lang]);
        expect(text).not.toMatch(/\b7\s*(дн|zile|days)/);
      }
    });
  }

  it("library texts no longer mention 7 days", () => {
    for (const d of [libraryRu, libraryRo, libraryEn]) {
      expect(JSON.stringify(d)).not.toMatch(/\b7\s*(дн|zile|days)/);
      expect(d.reuseStorage).toMatch(/6 (месяцев|luni|months)/);
    }
  });

  it("Romanian day counts take «de» from 20 on (also 120–199)", () => {
    expect(ro.fileLifecycle.daysLeft(1)).toBe("încă o zi");
    expect(ro.fileLifecycle.daysLeft(19)).toBe("încă 19 zile");
    expect(ro.fileLifecycle.daysLeft(20)).toBe("încă 20 de zile");
    expect(ro.fileLifecycle.daysLeft(105)).toBe("încă 105 zile");
    expect(ro.fileLifecycle.daysLeft(180)).toBe("încă 180 de zile");
    expect(ro.workshopBatches.historyExpiresIn(1)).toBe("ștergere peste 1 zi");
    expect(ro.workshopBatches.historyExpiresIn(7)).toBe("ștergere peste 7 zile");
    expect(ro.workshopBatches.historyExpiresIn(179)).toBe("ștergere peste 179 de zile");
  });

  it("Russian day counts for long windows", () => {
    expect(ru.fileLifecycle.daysLeft(180)).toBe("ещё 180 дней");
    expect(ru.fileLifecycle.daysLeft(171)).toBe("ещё 171 день");
    expect(ru.fileLifecycle.daysLeft(112)).toBe("ещё 112 дней");
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { defaultPostcardDraft, postcardDraftFromLineData, postcardPricingKey } from "./postcardDraft";
import { ru } from "@/lib/i18n/ru";
import type { BusinessCardLineData } from "@/lib/businessCard/types";

describe("postcard form: no cut choice (the workshop decides, 2026-12-16)", () => {
  it("a new draft and an old Purcell line's draft never carry figuredCut", () => {
    expect(defaultPostcardDraft().figuredCut).toBe(false);
    const old = {
      postcard: { purpose: "postcard", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: true, figuredCut: true },
    } as unknown as BusinessCardLineData;
    const d = postcardDraftFromLineData(old)!;
    expect(d.figuredCut).toBe(false);
    expect(d.roundedCorners).toBe(true);
  });

  it("the pricing key ignores figuredCut", () => {
    const base = defaultPostcardDraft();
    expect(postcardPricingKey({ ...base, figuredCut: true })).toBe(postcardPricingKey(base));
  });

  it("the form has no «Резка на Purcell» option and no label for it", () => {
    const postcardT = (ru.admin as unknown as Record<string, Record<string, unknown>>).postcard ?? {};
    expect(Object.keys(postcardT).filter((k) => k.startsWith("figuredCut"))).toEqual([]);
    const src = readFileSync(path.join(process.cwd(), "src/app/admin/_components/PostcardRowFields.tsx"), "utf8");
    expect(src).not.toMatch(/set\(\{\s*figuredCut/);
    expect(src).not.toMatch(/p\.figuredCut/);
  });
});

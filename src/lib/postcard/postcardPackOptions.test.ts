/** «Точный размер, не ужимать» and «Головой вверх, как книга» outside the raster: data, price, checks, history, dealer view. */
import { describe, expect, it } from "vitest";
import { BUSINESS_CARD_BACK_PAPER_TYPE, BUSINESS_CARD_FRONT_PAPER_TYPE } from "@/lib/businessCard/businessCardConstants";
import { dealerEditBusinessCardLineData } from "@/lib/dealerOrderEditView";
import { en } from "@/lib/i18n/en";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import { diffOrderEdit, parseOrderEditChanges, type OrderHistorySnapshot } from "@/lib/orderEditDiff";
import { describeOrderChanges } from "@/lib/orderHistoryChanges";
import { createAdminOrderSchema } from "@/lib/validations";
import { quotePostcardPack } from "./postcard";
import type { PostcardPackData } from "./postcardPack";
import { postcardPackIssue, repointPostcardPack } from "./postcardPackFiles";
import { postcardPackSnapshot } from "./postcardPackHistory";

const options = { purpose: "card", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false } as const;
const plain: PostcardPackData = {
  separateSets: true,
  cards: [1, 2].map((n) => ({ front: `u/${n}`, back: `u/${n}-inlay`, copies: 1, group: `Covers ${n}` })),
};
const BOTH = { exactSize: true, headUpBacks: true } as const;
const quote = (pack: PostcardPackData) => {
  const q = quotePostcardPack({
    paperSnapshot: { id: "p", name: "A4+ 150gr", gsm: 150, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, retailPricePerSheet: 12, dealerPricePerSheet: 8 },
    avgPaperCostPerSheet: null, presetId: "custom", trimWidthCm: 15.1, trimHeightCm: 11.8, options, customerType: "retail", pack,
  });
  if (!q.ok) throw new Error(q.code);
  return q;
};

describe("the options of a pack", () => {
  it("frozen only when on; price, sheets and stock do not depend on them", () => {
    const off = quote(plain);
    const on = quote({ ...plain, ...BOTH });
    expect(JSON.stringify(off.data.postcard!.pack)).toBe(JSON.stringify(plain));
    expect(on.data.postcard!.pack).toEqual({ ...plain, ...BOTH });
    expect({ ...on, data: { ...on.data, postcard: { ...on.data.postcard, pack: null } } }).toEqual({ ...off, data: { ...off.data, postcard: { ...off.data.postcard, pack: null } } });
  });

  it("a replaced file keeps them", () => {
    expect(repointPostcardPack({ ...plain, ...BOTH }, { from: "u/1", to: "u/new", paperType: BUSINESS_CARD_FRONT_PAPER_TYPE })).toMatchObject(BOTH);
  });

  it("the server takes them only as true, and the back direction only for loose two-sided cards", () => {
    const parse = (extra: Record<string, unknown>, cards = plain.cards) => {
      const backs = cards.filter((c) => c.back != null);
      return createAdminOrderSchema.safeParse({
        phone: "+37379123456",
        lines: [{
          productType: "postcard", quantity: 2, cardSides: backs.length ? "two" : "one", cardPresetId: "custom", cardTrimWidthCm: 15.1, cardTrimHeightCm: 11.8, sheetPaperId: "11111111-1111-4111-8111-111111111111", customerType: "retail",
          postcard: { ...options, pack: { separateSets: true, cards, ...extra } },
          files: [
            ...cards.map((c) => ({ fileName: `${c.front}.jpg`, fileUrl: c.front, copies: c.copies, color: "color", paperType: BUSINESS_CARD_FRONT_PAPER_TYPE })),
            ...backs.map((c) => ({ fileName: `${c.back}.jpg`, fileUrl: c.back!, copies: c.copies, color: "color", paperType: BUSINESS_CARD_BACK_PAPER_TYPE })),
          ],
        }],
      });
    };
    const issues = (r: ReturnType<typeof parse>) => JSON.stringify(r.error?.issues ?? []);
    const ok = parse(BOTH);
    expect(issues(ok)).toBe("[]");
    expect(ok.data!.lines![0]!.postcard!.pack).toMatchObject(BOTH);
    expect(Object.keys(parse({}).data!.lines![0]!.postcard!.pack!).sort()).toEqual(["cards", "separateSets"]);
    for (const bad of [{ exactSize: "yes" }, { exactSize: false }, { headUpBacks: 1 }]) expect(parse(bad).success).toBe(false);
    const single = plain.cards.map((c) => ({ ...c, back: null }));
    expect(parse({ exactSize: true }, single).success).toBe(true);
    expect(issues(parse({ headUpBacks: true }, single))).toContain("postcard_pack_head_up");
    expect(issues(parse({ headUpBacks: true, assembly: { binding: "spiral", edge: "top" } }))).toContain("postcard_pack_head_up");
    expect(postcardPackIssue({ ...plain, ...BOTH }, { quantity: 2, cardSides: "two" })).toBeNull();
  });

  it("history: one plain sentence for each, in three languages; nothing told when nothing changed", () => {
    const order = (pack: PostcardPackData): OrderHistorySnapshot => ({
      lines: [{ id: "l1", productType: "postcard", name: "150 г", qty: 2, filesKey: "same", files: [], optionsKey: "same", pack: postcardPackSnapshot(pack, []) }],
      price: 1, phone: "1", clientId: null, clientName: null, notes: null,
    });
    const told = (before: PostcardPackData, after: PostcardPackData, t = ru): string[] => {
      const changes = parseOrderEditChanges(JSON.parse(JSON.stringify({ changes: diffOrderEdit(order(before), order(after)) })));
      return describeOrderChanges(changes, t).flatMap((b) => b.rows.flatMap((r) => [...(r.value ? [r.value] : []), ...r.subs.map((x) => x.text)]));
    };
    const on = { ...plain, ...BOTH };
    expect(told(plain, plain)).toEqual([]);
    expect(told(on, on)).toEqual([]);
    expect(told(plain, on)).toEqual(["картинки печатаются точно в размер, без ужатия", "оборот теперь головой вверх, как в книге"]);
    expect(told(on, plain)).toEqual(["картинки снова немного ужимаются под рез", "оборот теперь через верх"]);
    expect(told(plain, { ...plain, exactSize: true }, ro)).toHaveLength(1);
    expect(told(plain, { ...plain, headUpBacks: true }, en)).toEqual(["backs are now head up, like a book"]);
  });

  it("a dealer who opens the order sees them as they are", () => {
    const { data } = quote({ ...plain, ...BOTH });
    const seen = dealerEditBusinessCardLineData(JSON.parse(JSON.stringify(data))) as { postcard: { pack: PostcardPackData } };
    expect(seen.postcard.pack).toMatchObject(BOTH);
  });
});

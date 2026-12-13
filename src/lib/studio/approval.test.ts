import { describe, expect, it } from "vitest";
import { shopDesignApprovalProblem, shopLineDesignSchema, studioFileProblem } from "@/lib/shop/designLine";
import { checkoutLine, parseCart, serializeCart } from "@/lib/storefront/cart";
import {
  checkoutDesign,
  designCartLine,
  designVariantMismatch,
  parseLineDesign,
  studioEditorPath,
  type ShopDesignLayout,
  type ShopLineStudio,
} from "@/lib/storefront/design";
import { isStudioCartLine } from "./productLine";
import { lineUnavailableText } from "@/lib/storefront/checkout";
import { shopT } from "@/lib/storefront/i18n";
import type { ShopUvZoneLine } from "@/lib/storefront/types";

const LAYOUT: ShopDesignLayout = {
  templateId: "studio:xmas-snow",
  text: "Crăciun fericit",
  fontFamily: "Playfair Display",
  textColor: "#14213d",
  backgroundColor: "transparent",
  photoUrls: [],
  photoSettings: [],
};
const STUDIO: ShopLineStudio = {
  v: 1,
  docId: "dabc123",
  approvedAt: "2026-11-05T10:00:00.000Z",
  checks: ["text", "edges", "quality", "product"],
  preview: "data:image/jpeg;base64,AAAA",
  templateId: "xmas-snow",
};

function line(studio?: ShopLineStudio) {
  return designCartLine({
    kind: "mug",
    slug: "cana-alba",
    variantId: "v1",
    quantity: 2,
    file: { fileKey: "uploads/1730000000000-mug.png", fileName: "mug.png" },
    layout: LAYOUT,
    preview: "data:image/jpeg;base64,BBBB",
    title: "Cană",
    optionsText: "Albă",
    image: null,
    lastTotal: 200,
    id: "line1",
    addedAt: 1,
    ...(studio ? { studio } : {}),
  });
}

describe("Studio approval on the cart line", () => {
  it("keeps the approval through localStorage and sends it to checkout", () => {
    const back = parseCart(serializeCart([line(STUDIO)]))[0]!;
    expect(back.design?.studio).toEqual(STUDIO);
    const sent = checkoutLine(back);
    expect(sent.design).toEqual({ editor: "mug", layout: LAYOUT, studio: STUDIO });
    expect(shopLineDesignSchema.safeParse(sent.design).success).toBe(true);
  });

  it("drops a malformed approval but keeps the design", () => {
    const quote = { kind: "mug" as const, productId: "v1", quantity: 1 };
    const bad = (studio: unknown) => parseLineDesign({ editor: "mug", layout: LAYOUT, studio }, quote);
    expect(bad({ ...STUDIO, approvedAt: "yesterday" })?.studio).toBeUndefined();
    expect(bad({ ...STUDIO, checks: ["text", "hack"] })?.studio).toBeUndefined();
    expect(bad({ ...STUDIO, docId: "x".repeat(61) })?.studio).toBeUndefined();
    expect(bad({ ...STUDIO, preview: `data:image/jpeg;base64,${"A".repeat(70_000)}` })?.studio).toEqual({ v: 1, docId: "dabc123", approvedAt: STUDIO.approvedAt, checks: STUDIO.checks, templateId: "xmas-snow" });
    expect(bad(undefined)?.layout).toEqual(LAYOUT);
  });

  it("old editor lines are unchanged (no studio key)", () => {
    const old = { ...line(), design: { editor: "mug" as const, layout: { ...LAYOUT, templateId: "photo_text" } } };
    expect(checkoutDesign(old.design)).toEqual({ editor: "mug", layout: old.design.layout });
  });

  it("links Studio lines back to the Studio", () => {
    expect(studioEditorPath("mug", { slug: "cana", variant: "v1", edit: "line1" })).toBe("/shop/studio/mug?slug=cana&variant=v1&edit=line1");
  });
});

describe("server: a Studio line needs the approval", () => {
  const parse = (d: unknown) => shopLineDesignSchema.parse(d);
  it("refuses a Studio layout without approval", () => {
    expect(shopDesignApprovalProblem(parse({ editor: "mug", layout: LAYOUT }))).toBe("studio_not_approved");
    expect(shopDesignApprovalProblem(parse({ editor: "mug", layout: { ...LAYOUT, templateId: "studio" } }))).toBe("studio_not_approved");
  });
  it("accepts it with approval, and old editor lines without", () => {
    expect(shopDesignApprovalProblem(parse({ editor: "mug", layout: LAYOUT, studio: STUDIO }))).toBeNull();
    expect(shopDesignApprovalProblem(parse({ editor: "mug", layout: { ...LAYOUT, templateId: "photo_text" } }))).toBeNull();
    expect(shopDesignApprovalProblem(undefined)).toBeNull();
  });
  it("refuses a design approved on another colour than the line orders — every Studio product with variants", () => {
    const quotes = (id: string) => [
      ["mug", { kind: "mug" as const, productId: id, quantity: 1 }],
      ["notebook", { kind: "notebook" as const, productId: id, quantity: 1 }],
      ["pen", { kind: "pen" as const, productId: id, quantity: 1 }],
      ...(["mug", "pen", "thermos"] as const).map((e) => [e, { kind: "uv" as const, source: "stock" as const, variantId: id, quantity: 2, zones: [{ id: "main" as const, placement: "front" as const, whiteLayers: 1, varnish: false, primer: false }] as [ShopUvZoneLine] }] as const),
    ] as const;
    for (const [editor, quote] of quotes("red")) {
      const design = parse({ editor, layout: LAYOUT, studio: { ...STUDIO, variantId: "red" } });
      expect(shopDesignApprovalProblem(design, quote), editor).toBeNull();
      const black = "productId" in quote ? { ...quote, productId: "black" } : { ...quote, variantId: "black" };
      expect(shopDesignApprovalProblem(design, black), editor).toBe("studio_other_variant");
      // Another quantity is fine.
      expect(shopDesignApprovalProblem(design, { ...quote, quantity: 7 }), editor).toBeNull();
      // Carts from before the release do not say which variant: taken as they are.
      expect(shopDesignApprovalProblem(parse({ editor, layout: LAYOUT, studio: STUDIO }), black), editor).toBeNull();
    }
  });
  it("keeps the approved variant through the cart's storage, drops a malformed one", () => {
    const quote = { kind: "mug" as const, productId: "v1", quantity: 1 };
    const d = parseLineDesign({ editor: "mug", layout: LAYOUT, studio: { ...STUDIO, variantId: "v1" } }, quote)!;
    expect(d.studio!.variantId).toBe("v1");
    expect(checkoutDesign(d).studio!.variantId).toBe("v1");
    expect(designVariantMismatch(d.studio, quote)).toBe(false);
    expect(designVariantMismatch(d.studio, { ...quote, productId: "v2" })).toBe(true);
    expect(parseLineDesign({ editor: "mug", layout: LAYOUT, studio: { ...STUDIO, variantId: 5 } }, quote)!.studio!.variantId).toBeUndefined();
  });
  it("a repeated order's Studio file keeps its variant in the cart and is refused on another one", () => {
    const quote = { kind: "mug" as const, productId: "white", quantity: 1 };
    const file = { editor: "mug" as const, variantId: "white" };
    const line = { id: "l", slug: "cana", title: "Cană", optionsText: "", image: null, quote, files: [{ fileKey: "shop-orders/1762250000000-a.png", fileName: "a.png" }], addedAt: 1, studioFile: file };
    expect(parseCart(serializeCart([line]))[0]!.studioFile).toEqual(file);
    expect(parseCart(serializeCart([{ ...line, studioFile: { editor: "x", variantId: "white" } as never }]))[0]!.studioFile).toBeUndefined();
    expect(studioFileProblem(file, { ...quote, quantity: 40 })).toBeNull();
    expect(studioFileProblem(undefined, quote)).toBeNull();
    expect(studioFileProblem(file, { ...quote, productId: "black" })).toBe("studio_file_other_variant");
    // The Studio may take that line over with a new design; not one of another kind.
    expect(isStudioCartLine(line, "mug")).toBe(true);
    expect(isStudioCartLine(line, "thermos")).toBe(false);
    for (const l of ["ro", "ru", "en"] as const) {
      const text = lineUnavailableText({ kind: "line_unavailable", index: 0, reason: "invalid", code: "studio_file_other_variant" } as never, "X", shopT(l));
      expect(text).toContain("X");
      expect(text).toContain(shopT(l)("edit"));
    }
  });
  it("tells the customer what to do, in three languages", () => {
    for (const l of ["ro", "ru", "en"] as const) {
      const text = lineUnavailableText({ kind: "line_unavailable", index: 0, reason: "invalid", code: "studio_other_variant" } as never, "X", shopT(l));
      expect(text).toContain("X");
      expect(text).toContain(shopT(l)("designOtherVariantFix"));
    }
    expect(studioEditorPath("thermos", { slug: "t", variant: "v2", edit: "l1", step: "verify" })).toBe("/shop/studio/thermos?slug=t&variant=v2&edit=l1&step=verify");
  });
  it("bounds the approval payload", () => {
    const ok = (s: unknown) => shopLineDesignSchema.safeParse({ editor: "mug", layout: LAYOUT, studio: s }).success;
    expect(ok(STUDIO)).toBe(true);
    expect(ok({ ...STUDIO, approvedAt: "not a date" })).toBe(false);
    expect(ok({ ...STUDIO, checks: ["nope"] })).toBe(false);
    expect(ok({ ...STUDIO, preview: "javascript:alert(1)" })).toBe(false);
    expect(ok({ ...STUDIO, preview: `data:image/jpeg;base64,${"A".repeat(60_001)}` })).toBe(false);
  });
});

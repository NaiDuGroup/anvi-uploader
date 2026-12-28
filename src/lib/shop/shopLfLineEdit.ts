import { normalizeLfFinishing } from "@/lib/largeFormat/lfFinishing";
import { lfMaterialFamilyKey } from "@/lib/largeFormat/lfMaterialFamily";
import type { LargeFormatLineData } from "@/lib/largeFormat/types";
import {
  SHOP_LF_MATERIALS,
  SHOP_LF_MATERIAL_FAMILY,
  SHOP_LF_PRODUCTS,
  SHOP_LF_RULES,
  shopLfStaffSummaryRu,
  type ShopLfMaterial,
  type ShopLfProduct,
  type ShopLfQuote,
} from "@/lib/storefront/largeFormat";
import { ORDER_STAFF_NOTES_MAX } from "@/lib/orderNotesLimit";
import { SHOP_TEST_ORDER_NOTE_PREFIX } from "./orderFlags";

/**
 * Wide-format line of a storefront order after a staff edit: the buyer's quote
 * (what the order page, «Comandă din nou» and the reports read) and the row of
 * the checkout's automatic note both follow the saved line. Pure.
 */

function asRecord(v: unknown): Record<string, unknown> | null {
  return v != null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** A stored wide-format quote; after a staff edit it may be one the shop itself would not sell. */
function storedLfQuote(raw: unknown): ShopLfQuote | null {
  const q = asRecord(raw);
  if (!q || q.kind !== "largeFormat" || !(SHOP_LF_PRODUCTS as readonly unknown[]).includes(q.product)) return null;
  return q as unknown as ShopLfQuote;
}

/** The product a material is sold as: the buyer's own while it offers the material. */
function productOfMaterial(material: ShopLfMaterial | undefined, prev: ShopLfProduct): ShopLfProduct {
  if (!material || SHOP_LF_RULES[prev].materials.includes(material)) return prev;
  return SHOP_LF_PRODUCTS.find((p) => SHOP_LF_RULES[p].materials.includes(material)) ?? prev;
}

const finishingKey = (q: Pick<ShopLfQuote, "finishing">): string => JSON.stringify(normalizeLfFinishing(q.finishing));

function sameQuote(a: ShopLfQuote, b: ShopLfQuote): boolean {
  return (
    a.product === b.product &&
    a.material === b.material &&
    a.kit === b.kit &&
    a.quantity === b.quantity &&
    a.widthCm === b.widthCm &&
    a.heightCm === b.heightCm &&
    (a.preset ?? false) === (b.preset ?? false) &&
    finishingKey(a) === finishingKey(b)
  );
}

/**
 * The buyer's quote brought in line with the saved line (material, size,
 * pieces, finishing, stand set). The same object when nothing changed; null
 * when the stored quote is not a wide-format one. A line the shop does not
 * sell (another material, too long…) gives a quote that `isShopLfQuote`
 * refuses: the order page shows the stored text, the reorder skips it.
 */
export function shopLfQuoteAfterEdit(rawQuote: unknown, line: LargeFormatLineData): ShopLfQuote | null {
  const prev = storedLfQuote(rawQuote);
  if (!prev) return null;
  let next: ShopLfQuote;
  if (line.kit) {
    next = { kind: "largeFormat", product: line.kit.kind, kit: line.kit.id, quantity: line.quantity };
  } else {
    const family: string = lfMaterialFamilyKey(line.materialSnapshot.name ?? "").toLowerCase();
    const material = SHOP_LF_MATERIALS.find((m) => SHOP_LF_MATERIAL_FAMILY[m] === family);
    const product = productOfMaterial(material, prev.product);
    const samePrint: boolean =
      product === prev.product &&
      material === prev.material &&
      line.printWidthCm === prev.widthCm &&
      line.printHeightCm === prev.heightCm;
    const sizing = SHOP_LF_RULES[product].sizing;
    const preset: boolean = samePrint
      ? prev.preset === true
      : (sizing === "preset" || sizing === "both") && line.sizePresetSnapshot != null;
    const finishing = normalizeLfFinishing(line.finishing?.input);
    next = {
      kind: "largeFormat",
      product,
      ...(material ? { material } : {}),
      widthCm: line.printWidthCm,
      heightCm: line.printHeightCm,
      quantity: line.quantity,
      ...(preset ? { preset: true as const } : {}),
      ...(finishing ? { finishing } : {}),
    };
  }
  return sameQuote(prev, next) ? prev : next;
}

/** Row texts of a wide-format line in the automatic note, as `buildShopStaffNotes` writes them (without «N) »). */
function noteRowOf(shopLineData: unknown): { full: string; short: string; shortWithComment: string } | null {
  const d = asRecord(shopLineData);
  const quote = storedLfQuote(d?.quote);
  if (!d || !quote) return null;
  const comment: string = typeof d.note === "string" && d.note ? ` — прим.: ${d.note}` : "";
  const short: string = shopLfStaffSummaryRu(quote, { short: true });
  return { full: shopLfStaffSummaryRu(quote) + comment, short, shortWithComment: short + comment };
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const AUTO_HEAD = new RegExp(`(?:^|\\n)(?:${escapeRegExp(SHOP_TEST_ORDER_NOTE_PREFIX)} )?Сайт · `);

/**
 * The order note after an edit: the automatic rows («1) Баннер 200×100 см, …
 * — 2 шт.») of changed wide-format lines are rewritten in place, everything
 * else (delivery, other rows, what the customer or the staff typed) stays to
 * the letter. A row is replaced only when it reads exactly as the checkout
 * wrote it for the line before the edit and there are as many such rows as
 * such lines; a shortened or hand-edited row is left as it is.
 *
 * `lines`: the order's lines before the edit, in order, with the
 * `shopLineData` they have now (`after` undefined = the line was removed).
 */
export function shopNotesAfterLfEdit(
  notes: string | null,
  lines: readonly { before: unknown; after: unknown }[],
  maxLength: number = ORDER_STAFF_NOTES_MAX,
): string | null {
  const head = notes ? AUTO_HEAD.exec(notes) : null;
  if (!notes || !head) return notes;
  const headEnd: number = head.index + head[0].length;
  const rows = lines.flatMap((l) => {
    const old = noteRowOf(l.before);
    return old ? [{ old, next: noteRowOf(l.after) }] : [];
  });
  const edits: { start: number; end: number; texts: string[] }[] = [];

  /** Rows reading `textOf(line)`, matched to the lines one by one; returns the lines with no such row at all. */
  const match = (left: typeof rows, form: "full" | "short"): typeof rows => {
    const unmatched: typeof rows = [];
    for (const text of new Set(left.map((r) => r.old[form]))) {
      const same = left.filter((r) => r.old[form] === text);
      const found = [...notes.matchAll(new RegExp(`(\\n\\d+\\) )${escapeRegExp(text)}(?=\\n|$)`, "g"))].filter((m) => m.index >= headEnd);
      if (found.length === 0) unmatched.push(...same);
      if (found.length !== same.length) continue;
      same.forEach((r, i) => {
        if (!r.next || r.next[form] === text) return;
        const start: number = found[i]!.index + found[i]![1]!.length;
        edits.push({ start, end: start + text.length, texts: form === "full" ? [r.next.full, r.next.shortWithComment] : [r.next.short] });
      });
    }
    return unmatched;
  };
  match(match(rows, "full"), "short");

  edits.sort((a, b) => a.start - b.start);
  let out = "";
  let from = 0;
  let length: number = notes.length;
  for (const e of edits) {
    // The notes editor refuses a longer note: the short form, else the row stays.
    const text = e.texts.find((t) => length + t.length - (e.end - e.start) <= maxLength);
    if (text == null) continue;
    out += notes.slice(from, e.start) + text;
    from = e.end;
    length += text.length - (e.end - e.start);
  }
  return out + notes.slice(from);
}

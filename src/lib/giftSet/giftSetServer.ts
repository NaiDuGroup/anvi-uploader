import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrCreateAccountingSettings, invalidateAccountingSettings } from "@/lib/accounting/accountingSettings";
import type { ResolvedAdminOrderLine } from "@/lib/adminOrderCreateHelpers";
import { AdminOrderResolveError } from "@/lib/adminOrderCreateHelpers";
import type { UvLineData } from "@/lib/uv/types";
import { dtfVariantPriceTiers } from "@/lib/dtf/stockGarments";
import { toNumber } from "@/lib/uv/stockItems";
import {
  isGiftSetBoxLineType,
  parseGiftSetTemplates,
  planGiftSets,
  READY_THERMOS_SET_COLOURS,
  readySetVariantPrice,
  type ReadySetVariantPrice,
  type StoredGiftSetPrice,
  type StoredReadySet,
  READY_THERMOS_SET_ITEM_SKU,
  type GiftSetPlanLine,
  type GiftSetTemplate,
} from "./giftSet";
import { uvLineAtGiftSetPrice } from "./giftSetUv";
import { GIFT_SET_CATEGORY_CODE } from "./giftSetCategory";
import {
  readySetNotebookSnapshot,
  readySetPenSnapshot,
  readySetUvDescription,
  type ReadySetVariant,
} from "./giftSetReadyLines";

/** «Шаблоны наборов» (stored, else the defaults). */
export async function loadGiftSetTemplates(): Promise<GiftSetTemplate[]> {
  const acct = await getOrCreateAccountingSettings();
  return parseGiftSetTemplates(acct.giftSetTemplates);
}

export async function saveGiftSetTemplates(templates: GiftSetTemplate[]): Promise<void> {
  await prisma.accountingSettings.upsert({
    where: { id: "default" },
    create: { id: "default", giftSetTemplates: templates as unknown as Prisma.InputJsonValue },
    update: { giftSetTemplates: templates as unknown as Prisma.InputJsonValue },
  });
  invalidateAccountingSettings();
}

function lineCopies(r: ResolvedAdminOrderLine): number {
  // The box of a set has no file: N boxes = its quantity.
  if (isGiftSetBoxLineType(r.input.productType)) return r.input.quantity ?? 0;
  if (r.input.productType === "uv_print") {
    return (r.uvExtras?.uvLineData as UvLineData | undefined)?.quantity ?? r.input.uv?.quantity ?? 0;
  }
  return r.input.files.reduce((s, f) => s + (Number.isFinite(f.copies) ? f.copies : 0), 0);
}

/**
 * Checks and prices the set groups of resolved lines (in place): assembled
 * and ready set lines get their share of the set price as the price per
 * piece (`manualUnitPriceMdl`; a ready set's UV zone line: as its line
 * total), a ready set's notebook / pen lines get the set item's snapshot;
 * every set line gets `giftSetExtras` (group id + set data). Lines outside a
 * set are untouched. Throws {@link AdminOrderResolveError} with a stable code.
 * `allowManualPrice`: staff may override the price of one set; dealers never.
 */
export async function applyGiftSetsToResolved(
  resolved: ResolvedAdminOrderLine[],
  opts: {
    allowManualPrice: boolean;
    /** Edit: the order's stored set prices (`storedGiftSetPrices`) — a saved set keeps its price when the template changed. */
    storedPrices?: ReadonlyMap<string, StoredGiftSetPrice>;
    /** Edit: the order's saved ready sets (`storedReadySets`) — a sold-out colour is refused unless the set was saved in it. */
    storedReady?: ReadonlyMap<string, StoredReadySet>;
  },
): Promise<void> {
  if (!resolved.some((r) => r.input.set)) return;
  const templates = await loadGiftSetTemplates();

  // Ready sets: the set item's colour variant named by the lines.
  const variantIds = [
    ...new Set(
      resolved
        .map((r) => r.input.set?.readyVariantId ?? null)
        .filter((v): v is string => Boolean(v)),
    ),
  ];
  const variants = variantIds.length
    ? await prisma.stockVariant.findMany({
        where: { id: { in: variantIds } },
        select: {
          id: true,
          sku: true,
          label: true,
          options: true,
          // The set's price lives on the colour variant's stock card (sell / dealer); never the cost.
          sellPrice: true,
          dealerPrice: true,
          priceTiers: true,
          item: { select: { sku: true } },
        },
      })
    : [];
  const variantById = new Map(variants.map((v) => [v.id, v]));
  const readyVariant = (
    r: ResolvedAdminOrderLine,
  ): (ReadySetVariant & { itemSku: string; price: ReadySetVariantPrice }) | null => {
    // Print lines and the stock line of a ready set all name the colour variant.
    const id = r.input.set?.readyVariantId ?? null;
    const v = id ? variantById.get(id) : undefined;
    if (!v) return null;
    const opts = (v.options ?? {}) as Record<string, unknown>;
    const colourLabel = (typeof opts.color === "string" && opts.color.trim()) || v.label?.trim() || null;
    const colorHex = typeof opts.colorHex === "string" && /^#[0-9a-f]{6}$/i.test(opts.colorHex) ? opts.colorHex : null;
    const dealer = toNumber(v.dealerPrice);
    const price = readySetVariantPrice({
      priceTiers: dtfVariantPriceTiers(v.priceTiers, v.sellPrice),
      dealerPriceMdl: dealer != null && dealer >= 0 ? dealer : null,
    });
    return { sku: v.sku, colourLabel, colorHex, itemSku: v.item.sku, price };
  };

  const planLines: GiftSetPlanLine[] = resolved.map((r) => {
    const li = r.input;
    const rv = readyVariant(r);
    return {
      productType: li.productType,
      set: li.set ?? null,
      quantity: lineCopies(r),
      customerType: li.customerType === "dealer" ? "dealer" : "retail",
      readyItemSku: rv?.itemSku ?? null,
      readyVariantSku: rv?.sku ?? null,
      readyColourLabel: rv?.colourLabel ?? null,
      readyVariantPrice: rv?.price ?? null,
      otherItem: Boolean(
        (li.productType === "mug" && (li.mugOther || !r.mugExtras?.stockVariantId)) ||
          (li.productType === "notebook" && (li.notebookOther || !r.notebookExtras?.stockVariantId)) ||
          (li.productType === "pen" && (li.penOther || !r.penExtras?.stockVariantId)) ||
          // UV: a client item (a ready set's thermos is the set item, written off by the set).
          (li.productType === "uv_print" && li.uv?.source === "client"),
      ),
    };
  });
  const plan = planGiftSets(planLines, templates, opts);
  if (!plan.ok) throw new AdminOrderResolveError(plan.code);

  // Stock lines: the box's / ready set item's stock variant (by its SKU).
  const boxSkus = [
    ...new Set(
      [...plan.byLine.values()].filter(({ data }) => data.role === "box" && data.boxSku).map(({ data }) => data.boxSku!),
    ),
  ];
  const boxVariants = boxSkus.length
    ? await prisma.stockVariant.findMany({ where: { sku: { in: boxSkus } }, select: { id: true, sku: true } })
    : [];
  const boxVariantBySku = new Map(boxVariants.map((v) => [v.sku, v.id]));

  for (const [i, { groupId, data }] of plan.byLine) {
    const r = resolved[i]!;
    r.giftSetExtras = { setGroupId: groupId, setData: data };
    if (data.role === "box") {
      // A/B box / C set item: no print, no price of its own («входит в набор»); written off through `setData.boxSku`.
      r.setBoxExtras = { stockVariantId: data.boxSku ? (boxVariantBySku.get(data.boxSku) ?? null) : null };
      r.manualUnitPriceMdl = null;
    } else if (data.kind === "ready" && data.zoneId) {
      const template = templates.find((t) => t.id === data.templateId)!;
      const zone = template.zones.find((z) => z.id === data.zoneId)!;
      const rv = readyVariant(r)!;
      if (r.input.productType === "notebook") {
        r.notebookExtras = {
          stockVariantId: null,
          notebookProductSnapshot: readySetNotebookSnapshot(zone, rv, randomUUID()) as unknown as Prisma.InputJsonValue,
        };
        r.manualUnitPriceMdl = data.lineUnitPriceMdl;
      } else if (r.input.productType === "pen") {
        r.penExtras = {
          stockVariantId: null,
          penProductSnapshot: readySetPenSnapshot(zone, rv) as unknown as Prisma.InputJsonValue,
        };
        r.manualUnitPriceMdl = data.lineUnitPriceMdl;
      } else if (r.uvExtras) {
        const uv = r.uvExtras.uvLineData;
        const named: UvLineData = uv.clientItem
          ? { ...uv, clientItem: { ...uv.clientItem, description: readySetUvDescription(zone, rv.colourLabel) } }
          : uv;
        r.uvExtras = { uvLineData: uvLineAtGiftSetPrice(named, data.lineTotalMdl) };
      }
    } else {
      r.manualUnitPriceMdl = data.lineUnitPriceMdl;
    }
  }
}

export { GIFT_SET_CATEGORY_CODE };

/**
 * Creates the thermos set stock item (one variant per colour, 0 pcs, no cost)
 * in «Подарочные наборы» (created when missing, UV). Prices from the template
 * (retail / dealer). Idempotent: an existing item / variant is kept.
 * Stock arrives later through a receipt or «Инвентаризация».
 */
export async function createReadyGiftSetStockItem(template: GiftSetTemplate): Promise<{ itemId: string; created: boolean }> {
  const sku = template.readyItemSku ?? READY_THERMOS_SET_ITEM_SKU;
  return prisma.$transaction(async (tx) => {
    const existing = await tx.stockItem.findUnique({ where: { sku }, select: { id: true } });
    if (existing) return { itemId: existing.id, created: false };
    const category =
      (await tx.stockCategory.findUnique({ where: { code: GIFT_SET_CATEGORY_CODE }, select: { id: true } })) ??
      (await tx.stockCategory.create({
        data: {
          code: GIFT_SET_CATEGORY_CODE,
          kind: "product",
          nameRo: "Seturi cadou",
          nameRu: "Подарочные наборы",
          nameEn: "Gift sets",
          unit: "pcs",
          printMethods: ["uv"],
          sortOrder: 90,
        },
        select: { id: true },
      }));
    const item = await tx.stockItem.create({
      data: {
        categoryId: category.id,
        sku,
        nameRu: `Набор: ${template.name.toLowerCase()}`,
        nameRo: "Set cadou: termos, agendă, pix",
        nameEn: "Gift set: thermos, notebook, pen",
        printMethods: ["uv"],
        attributes: { giftSetTemplateId: template.id, contents: "термос, блокнот, ручка, пакет" },
        internalNotes: "Готовый набор из Китая (коробка с блокнотом, ручкой, термосом и пакетом). Создан из «Шаблоны наборов».",
        variants: {
          create: READY_THERMOS_SET_COLOURS.map((c, i) => ({
            sku: `${sku}-${c.code}`,
            label: c.label,
            options: { color: c.label, colorHex: c.hex },
            sellPrice: template.retailPriceMdl,
            dealerPrice: template.dealerPriceMdl,
            sortOrder: i,
          })),
        },
      },
      select: { id: true },
    });
    return { itemId: item.id, created: true };
  });
}

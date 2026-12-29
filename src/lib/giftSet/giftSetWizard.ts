/**
 * «Набор» in the order wizard — pure helpers (the wizard and its tests share them).
 *
 * A set is a group of wizard rows sharing `giftSet.groupId`:
 *  - assembled: one row per component, each a normal pen / notebook / mug
 *    row with its own file; quantity = N sets on every row; the box is a row
 *    of the set too, but derived (no file, no slot): shown under the set's
 *    rows ({@link giftSetBoxRows}) and sent as its own `set_box` line
 *    ({@link withGiftSetBoxLines});
 *  - ready: one row per printed component (thermos / notebook / pen file);
 *    on save each row becomes its own line (`readyZoneLineType`: notebook /
 *    pen / UV client item); the set item (colour variant) is the set's
 *    derived stock row, sent as a `set_box` line like the A/B box.
 */
import {
  designerProductForCategory,
  printMethodForDesignerProduct,
  type DesignerPrintMethod,
} from "@/lib/printMethods/designerProducts";
import type { UvStockItemJson } from "@/lib/uv/dto";
import {
  GIFT_SET_BOX_LINE_TYPE,
  giftSetBoxName,
  giftSetReadyUnitLabel,
  readyZoneLineType,
  skuMatches,
  splitSetUnitPrice,
  type GiftSetCustomerType,
  type GiftSetLineRole,
  type GiftSetRole,
  type GiftSetTemplate,
  type OrderLineSetData,
  type StoredGiftSetPrice,
  type StoredReadySet,
  giftSetPriceOnSave,
  readySetPricedTemplate,
  readySetVariantPrice,
  isReadyColourSoldOut,
  readySoldOutProblem,
} from "./giftSet";

/** What a wizard row keeps about its set. */
export interface GiftSetRowAssign {
  groupId: string;
  templateId: string;
  /** Never «box»: the box row is derived from the set ({@link giftSetBoxRows}). */
  role: Exclude<GiftSetLineRole, "box">;
  /** Ready set: the zone (component) this row's file is for. */
  zoneId?: string;
  /** Ready set: the colour variant of the set item. */
  readyVariantId?: string;
  quantity: number;
  /** Staff: price of one set instead of the template's (null = template). */
  manualUnitPriceMdl: number | null;
  /**
   * Edit: the price the saved set was sold at (`OrderLine.setData`). It stays
   * when the template price changes later — the server keeps it the same way
   * (`giftSetPriceOnSave`); a new template / customer type takes today's price.
   */
  savedPrice?: StoredGiftSetPrice | null;
  /**
   * Edit: the colour and number of sets a ready set was saved with. That
   * colour stays valid when it is marked «Нет в наличии» later (as on the
   * server, `readySoldOutProblem`); a repeated order has none.
   */
  savedReady?: StoredReadySet | null;
}

/** What the set dialog returns. */
export interface GiftSetChoice {
  templateId: string;
  quantity: number;
  /** Assembled: picked variant per component. */
  variants: Partial<Record<GiftSetRole, string>>;
  /** Ready: picked colour variant. */
  readyVariantId: string | null;
  manualUnitPriceMdl: number | null;
}

export interface GiftSetCatalogs {
  uv: readonly UvStockItemJson[];
  sublimation: readonly UvStockItemJson[];
}

function methodFor(role: GiftSetRole): DesignerPrintMethod {
  return printMethodForDesignerProduct(role)!;
}

/** Stock variants offered for a component: the role's category, matching the template's SKU glob. */
export function giftSetComponentOptions(
  template: GiftSetTemplate,
  role: GiftSetRole,
  catalogs: GiftSetCatalogs,
): UvStockItemJson[] {
  const comp = template.components.find((c) => c.role === role);
  if (!comp) return [];
  const method = methodFor(role);
  const items = method === "uv_print" ? catalogs.uv : catalogs.sublimation;
  return items.filter((i) => designerProductForCategory(method, i.categoryCode) === role && skuMatches(comp.skuMatch, i.sku));
}

/** Colour variants of a ready set's stock item (UV catalog, SKU = item SKU or `<item SKU>-…`). */
export function readyGiftSetVariants(template: GiftSetTemplate, uvItems: readonly UvStockItemJson[]): UvStockItemJson[] {
  const sku = template.readyItemSku;
  if (!sku) return [];
  const up = sku.toUpperCase();
  return uvItems.filter((i) => i.sku.toUpperCase() === up || i.sku.toUpperCase().startsWith(`${up}-`));
}

/** Colours of a ready set that can be ordered (not marked «Нет в наличии»). */
export function readyGiftSetVariantsOnSale(template: GiftSetTemplate, uvItems: readonly UvStockItemJson[]): UvStockItemJson[] {
  return readyGiftSetVariants(template, uvItems).filter((i) => !isReadyColourSoldOut(template, i.sku));
}

/** Every colour of a ready set is marked «Нет в наличии»: the set cannot be ordered. */
export function isReadyGiftSetSoldOut(template: GiftSetTemplate, uvItems: readonly UvStockItemJson[]): boolean {
  return readyGiftSetVariants(template, uvItems).length > 0 && readyGiftSetVariantsOnSale(template, uvItems).length === 0;
}

/** Why a ready set cannot go in with this colour («Нет в наличии»), or null. */
export function giftSetSoldOutProblem(
  template: GiftSetTemplate,
  choice: Pick<GiftSetChoice, "readyVariantId" | "quantity">,
  uvItems: readonly UvStockItemJson[],
  saved?: StoredReadySet | null,
): "sold_out" | "sold_out_quantity" | null {
  const id = choice.readyVariantId;
  if (template.kind !== "ready" || !id) return null;
  const sku = uvItems.find((i) => i.id === id)?.sku;
  const problem = readySoldOutProblem(template, { variantId: id, sku }, choice.quantity, saved);
  return problem === null ? null : problem === "gift_set_colour_sold_out" ? "sold_out" : "sold_out_quantity";
}

/**
 * The template with the prices the server charges: a ready set takes the
 * stock card prices of the picked colour (before a colour is picked: of the
 * first colour that has a sell price); assembled sets keep the template's.
 */
export function giftSetPricedTemplate(
  template: GiftSetTemplate,
  readyVariantId: string | null | undefined,
  uvItems: readonly UvStockItemJson[],
): GiftSetTemplate {
  if (template.kind !== "ready") return template;
  const colours = readyGiftSetVariants(template, uvItems);
  const item = readyVariantId
    ? colours.find((i) => i.id === readyVariantId)
    : (colours.find((i) => (i.priceTiers?.length ?? 0) > 0) ?? colours[0]);
  return readySetPricedTemplate(template, item ? readySetVariantPrice(item) : null);
}

/** Every stock variant of a component's type (any mug / notebook / pen): an assembled set's row takes any of them. */
export function giftSetRoleOptions(role: GiftSetRole, catalogs: GiftSetCatalogs): UvStockItemJson[] {
  const method = methodFor(role);
  const items = method === "uv_print" ? catalogs.uv : catalogs.sublimation;
  return items.filter((i) => designerProductForCategory(method, i.categoryCode) === role);
}

/**
 * Default choice: per component the first in-stock variant of the template's
 * SKU glob (else its first); when nothing matches the glob, the first in-stock
 * item of the component's type — the row starts filled, the manager changes
 * the item in the row. A ready set never starts on a sold-out colour (null
 * when every colour is).
 */
export function defaultGiftSetChoice(template: GiftSetTemplate, catalogs: GiftSetCatalogs): GiftSetChoice {
  const pick = (items: UvStockItemJson[]): string | undefined => (items.find((i) => i.stockQuantity > 0) ?? items[0])?.id;
  const variants: Partial<Record<GiftSetRole, string>> = {};
  for (const c of template.components) {
    const id = pick(giftSetComponentOptions(template, c.role, catalogs)) ?? pick(giftSetRoleOptions(c.role, catalogs));
    if (id) variants[c.role] = id;
  }
  return {
    templateId: template.id,
    quantity: 1,
    variants,
    readyVariantId: template.kind === "ready" ? (pick(readyGiftSetVariantsOnSale(template, catalogs.uv)) ?? null) : null,
    manualUnitPriceMdl: null,
  };
}

/** Why the dialog cannot apply the choice yet, or null. */
export function giftSetChoiceProblem(
  template: GiftSetTemplate,
  choice: GiftSetChoice,
  /** Ready set: the UV catalog (sold-out colours) and, on edit, the colour it was saved in. */
  opts: { uvItems?: readonly UvStockItemJson[]; savedReady?: StoredReadySet | null } = {},
): "quantity" | "variant" | "ready_item_missing" | "sold_out" | "sold_out_quantity" | null {
  if (!Number.isInteger(choice.quantity) || choice.quantity < 1) return "quantity";
  if (template.kind === "ready") {
    if (choice.readyVariantId) return giftSetSoldOutProblem(template, choice, opts.uvItems ?? [], opts.savedReady);
    return isReadyGiftSetSoldOut(template, opts.uvItems ?? []) ? "sold_out" : "ready_item_missing";
  }
  return template.components.every((c) => choice.variants[c.role]) ? null : "variant";
}

/** One wizard row a set becomes. */
export interface GiftSetRowPlan {
  role: Exclude<GiftSetLineRole, "box">;
  /** Component / zone label («Кружка», «Термос»). */
  label: string;
  /** Assembled: designer product + its print method + variant. */
  productType: GiftSetRole | "uv_print";
  method: DesignerPrintMethod;
  variantId: string;
  zoneId?: string;
  /** Ready: print size of the zone (cm), for the artwork check. */
  sizeCm?: { widthCm: number; heightCm: number };
  /** Ready: order line type the row becomes on save. */
  lineType?: "notebook" | "pen" | "uv_print";
}

/** Rows (in order) a set choice becomes. */
export function giftSetRowPlans(template: GiftSetTemplate, choice: GiftSetChoice): GiftSetRowPlan[] {
  if (template.kind === "ready") {
    const variantId = choice.readyVariantId ?? "";
    return template.zones.map((z) => ({
      role: "ready" as const,
      label: z.label,
      productType: "uv_print" as const,
      method: "uv_print" as const,
      variantId,
      zoneId: z.id,
      sizeCm: { widthCm: z.widthCm, heightCm: z.heightCm },
      lineType: readyZoneLineType(z.id),
    }));
  }
  return template.components.map((c) => ({
    role: c.role,
    label: c.label,
    productType: c.role,
    method: methodFor(c.role),
    variantId: choice.variants[c.role] ?? "",
  }));
}

/** Line total of every set row as the server will bill it (the set price split by component / zone weight). */
export function giftSetRowTotals(
  rows: readonly { slotId: string; giftSet: GiftSetRowAssign | null | undefined }[],
  templates: readonly GiftSetTemplate[],
  customerType: GiftSetCustomerType,
  opts: {
    allowManualPrice: boolean;
    /** UV catalog: a ready set is priced by its colour variant's stock card. */
    uvItems?: readonly UvStockItemJson[];
  },
): Map<string, number> {
  const out = new Map<string, number>();
  const groups = new Map<string, { slotId: string; giftSet: GiftSetRowAssign }[]>();
  for (const r of rows) {
    if (!r.giftSet) continue;
    const g = groups.get(r.giftSet.groupId) ?? [];
    g.push({ slotId: r.slotId, giftSet: r.giftSet });
    groups.set(r.giftSet.groupId, g);
  }
  for (const g of groups.values()) {
    const first = g[0]!.giftSet;
    const template = templates.find((t) => t.id === first.templateId);
    if (!template) {
      g.forEach((r) => out.set(r.slotId, 0));
      continue;
    }
    const readyVariantId = g.map((r) => r.giftSet.readyVariantId).find((v) => v != null) ?? null;
    const priced = readyVariantId ? giftSetPricedTemplate(template, readyVariantId, opts.uvItems ?? []) : template;
    const price = giftSetPriceOnSave(
      priced,
      customerType,
      first.manualUnitPriceMdl,
      g.map((r) => r.giftSet.savedPrice).find((p) => p != null),
      opts.allowManualPrice,
    );
    const weights = g.map((r) =>
      template.kind === "ready"
        ? (template.zones.find((z) => z.id === r.giftSet.zoneId)?.weight ?? 0)
        : (template.components.find((c) => c.role === r.giftSet.role)?.weight ?? 0),
    );
    const shares = splitSetUnitPrice(price.unitPriceMdl, weights);
    g.forEach((r, i) => out.set(r.slotId, Math.round(shares[i]! * first.quantity * 100) / 100));
  }
  return out;
}

/** Wizard row data of a stored set line (edit): one row per file; ready-set rows by zone. */
export function giftSetRowFromLine(
  setGroupId: string,
  data: OrderLineSetData,
  /** Legacy ready set (one UV line): zone from the file tag, variant from the UV item. */
  extra: { zoneId?: string; readyVariantId?: string },
): GiftSetRowAssign {
  const zoneId = data.zoneId ?? extra.zoneId;
  const readyVariantId = data.readyVariantId ?? extra.readyVariantId;
  return {
    groupId: setGroupId,
    templateId: data.templateId,
    // A box line has no file, so it never becomes a row (callers skip it).
    role: data.role === "box" ? "ready" : data.role,
    quantity: data.quantity,
    manualUnitPriceMdl: data.priceSource === "manual" ? data.unitPriceMdl : null,
    savedPrice: {
      templateId: data.templateId,
      customerType: data.customerType,
      unitPriceMdl: data.unitPriceMdl,
      priceSource: data.priceSource,
    },
    ...(data.kind === "ready" && readyVariantId ? { savedReady: { variantId: readyVariantId, quantity: data.quantity } } : {}),
    ...(zoneId ? { zoneId } : {}),
    ...(readyVariantId ? { readyVariantId } : {}),
  };
}

/** Slot ids of the set a slot belongs to (just the slot when it is not in a set). */
export function giftSetGroupSlotIds(
  slotId: string,
  rows: readonly { slotId: string; giftSet: GiftSetRowAssign | null | undefined }[],
): string[] {
  const gid = rows.find((r) => r.slotId === slotId)?.giftSet?.groupId;
  if (!gid) return [slotId];
  return rows.filter((r) => r.giftSet?.groupId === gid).map((r) => r.slotId);
}

// ─── The box row ────────────────────────────────────────────────────────────────

/** The stock row of one set (A/B box, C set item), shown under the set's last row. */
export interface GiftSetBoxRow {
  groupId: string;
  /** Slot of the set's last row (the stock row goes right after it). */
  afterSlotId: string;
  /** SKU written off: the box (A/B) / the set item's colour variant (C; "" while the colour is unknown). */
  boxSku: string;
  /** «Коробка 30×23×8,5» / «Набор с термосом · чёрный». */
  name: string;
  /** N sets = N units. */
  quantity: number;
  kind: "assembled" | "ready";
  /** Ready set: the colour variant (`StockVariant.id`). */
  variantId?: string;
}

/** What the wizard knows about a ready set's colour variant (UV catalog). */
export interface GiftSetVariantInfo {
  sku: string;
  /** «чёрный». */
  label: string | null;
}

/**
 * Stock rows of the wizard's sets by the slot they follow: the box of an
 * assembled set whose template has one, the set item of a ready set.
 */
export function giftSetBoxRows(
  rows: readonly { slotId: string; giftSet: GiftSetRowAssign | null | undefined }[],
  templates: readonly GiftSetTemplate[],
  variants: ReadonlyMap<string, GiftSetVariantInfo> = new Map(),
): Map<string, GiftSetBoxRow> {
  const last = new Map<string, { slotId: string; gs: GiftSetRowAssign }>();
  for (const r of rows) if (r.giftSet) last.set(r.giftSet.groupId, { slotId: r.slotId, gs: r.giftSet });
  const out = new Map<string, GiftSetBoxRow>();
  for (const [groupId, { slotId, gs }] of last) {
    const template = templates.find((t) => t.id === gs.templateId);
    if (!template) continue;
    if (template.kind === "ready") {
      const v = gs.readyVariantId ? variants.get(gs.readyVariantId) : undefined;
      const label = giftSetReadyUnitLabel(template);
      out.set(slotId, {
        groupId,
        afterSlotId: slotId,
        boxSku: v?.sku ?? "",
        name: v?.label ? `${label} · ${v.label}` : label,
        quantity: gs.quantity,
        kind: "ready",
        ...(gs.readyVariantId ? { variantId: gs.readyVariantId } : {}),
      });
      continue;
    }
    if (!template.boxSku) continue;
    out.set(slotId, {
      groupId,
      afterSlotId: slotId,
      boxSku: template.boxSku,
      name: giftSetBoxName(template.boxSku),
      quantity: gs.quantity,
      kind: "assembled",
    });
  }
  return out;
}

/** The box line of a set as the wizard sends it: no file, N boxes, `set.role` «box». */
export interface GiftSetBoxLineInput {
  productType: typeof GIFT_SET_BOX_LINE_TYPE;
  orderLineId?: string;
  quantity: number;
  customerType?: "retail" | "dealer";
  set: ReturnType<typeof giftSetLineInput>;
  files: never[];
}

/**
 * Lines with each set's stock line (A/B box, C set item) added right after
 * the set's last line (the set's lines stay together). The stock line keeps
 * its stored id (`boxLineIdByGroup`, edit) so the edit does not recreate it.
 */
export function withGiftSetBoxLines<L extends { set?: { groupId: string; templateId: string; quantity: number; role: GiftSetLineRole; manualUnitPriceMdl?: number | null; readyVariantId?: string | null } | undefined; customerType?: "retail" | "dealer" }>(
  lines: readonly L[],
  templates: readonly GiftSetTemplate[],
  boxLineIdByGroup: ReadonlyMap<string, string> = new Map(),
): (L | GiftSetBoxLineInput)[] {
  const lastIndex = new Map<string, number>();
  lines.forEach((l, i) => {
    if (l.set && l.set.role !== "box") lastIndex.set(l.set.groupId, i);
  });
  const out: (L | GiftSetBoxLineInput)[] = [];
  lines.forEach((l, i) => {
    if (l.set?.role === "box") return; // rebuilt below
    out.push(l);
    const set = l.set;
    if (!set || lastIndex.get(set.groupId) !== i) return;
    const template = templates.find((t) => t.id === set.templateId);
    if (!template || (template.kind === "assembled" && !template.boxSku)) return;
    const id = boxLineIdByGroup.get(set.groupId);
    out.push({
      productType: GIFT_SET_BOX_LINE_TYPE,
      ...(id ? { orderLineId: id } : {}),
      quantity: set.quantity,
      ...(l.customerType ? { customerType: l.customerType } : {}),
      set: {
        groupId: set.groupId,
        templateId: set.templateId,
        quantity: set.quantity,
        role: "box",
        manualUnitPriceMdl: set.manualUnitPriceMdl ?? null,
        // Ready set: the colour variant the stock line writes off.
        ...(template.kind === "ready" && set.readyVariantId ? { readyVariantId: set.readyVariantId } : {}),
      },
      files: [],
    });
  });
  return out;
}

/** «Кружка — Кружка цветная внутри и ручка 330 мл», «Ручка — ARDENES»: the component and what its options have in common. */
export function giftSetComponentTitle(
  label: string,
  skuMatch: string,
  items: readonly Pick<UvStockItemJson, "variantLabel" | "itemNames" | "name">[],
): string {
  const names = items.map((i) => i.itemNames.ru?.trim() || i.name);
  const words = names.map((n) => n.split(/\s+/).filter((w) => w && !/^[—–-]$/.test(w)));
  const common =
    words.length > 0 ? words[0]!.filter((w) => words.every((ws) => ws.some((x) => x.toLowerCase() === w.toLowerCase()))).join(" ") : "";
  // The SKU family of the template («ARDENES_*» → «ARDENES»), when the names add nothing.
  const family = skuMatch.split("*")[0]!.replace(/[_\-\s]+$/, "");
  const detail =
    common && common.toLowerCase() !== label.toLowerCase() && items.length > 1
      ? common
      : family.length >= 3
        ? family
        : items.length === 1
          ? names[0]!
          : "";
  return detail ? `${label} — ${detail}` : label;
}

/** The `set` field a set row sends with its order line. */
export function giftSetLineInput(gs: GiftSetRowAssign): {
  groupId: string;
  templateId: string;
  quantity: number;
  role: GiftSetLineRole;
  manualUnitPriceMdl: number | null;
  zoneId?: string;
  readyVariantId?: string;
} {
  return {
    groupId: gs.groupId,
    templateId: gs.templateId,
    quantity: gs.quantity,
    role: gs.role,
    manualUnitPriceMdl: gs.manualUnitPriceMdl,
    ...(gs.role === "ready" && gs.zoneId ? { zoneId: gs.zoneId } : {}),
    ...(gs.role === "ready" && gs.readyVariantId ? { readyVariantId: gs.readyVariantId } : {}),
  };
}

// ─── Stock already in the unsaved order ─────────────────────────────────────────

/** One wizard row as the stock counter sees it. */
export interface GiftSetStockRow {
  slotId: string;
  giftSet: GiftSetRowAssign | null | undefined;
  /** Stock variant the row takes (designer / UV / sublimation stock item), else null. */
  variantId: string | null;
  /** Pieces the row takes. */
  quantity: number;
  /** Row of the saved order being edited: its stock is already off the counts. */
  saved: boolean;
}

/**
 * Units the unsaved order takes beyond the stock counts, per stock variant id
 * and per box SKU (`box:<SKU>`), apart from the set being edited
 * (`excludeGroupId`): the set dialog subtracts them from the stock it shows.
 * New rows count; rows of the saved order are already off the stock, except
 * the edited set's own saved rows, which come back (negative) — only what the
 * set actually holds on the ledger (`savedHeld`: group id → variant id /
 * `box:<SKU>` → units; a set saved short → «Закупка» holds 0). Without
 * `savedHeld` the ordered quantity comes back. A ready set takes one set item
 * per set, a set's box one per set (once per group).
 */
export function giftSetReservedStock(
  rows: readonly GiftSetStockRow[],
  templates: readonly GiftSetTemplate[],
  excludeGroupId: string | null,
  savedHeld?: ReadonlyMap<string, ReadonlyMap<string, number>>,
): Map<string, number> {
  const out = new Map<string, number>();
  const add = (key: string, n: number): void => {
    if (n !== 0) out.set(key, (out.get(key) ?? 0) + n);
  };
  // Held units of the edited set still to give back (each unit once across its rows).
  const heldLeft = new Map<string, number>(excludeGroupId ? (savedHeld?.get(excludeGroupId) ?? []) : []);
  const giveBack = (key: string, n: number): void => {
    if (!savedHeld) return add(key, -n);
    const left = heldLeft.get(key) ?? 0;
    const k = Math.min(n, left);
    if (k > 0) {
      heldLeft.set(key, left - k);
      add(key, -k);
    }
  };
  const seenGroups = new Set<string>();
  for (const r of rows) {
    const gs = r.giftSet;
    const edited = Boolean(gs && gs.groupId === excludeGroupId);
    // Saved rows: already off the stock; the edited set's own come back.
    if (edited ? !r.saved : r.saved) continue;
    const take = (key: string, n: number): void => (edited ? giveBack(key, n) : add(key, n));
    if (gs?.role !== "ready" && r.variantId) take(r.variantId, r.quantity);
    if (gs && !seenGroups.has(gs.groupId)) {
      seenGroups.add(gs.groupId);
      if (gs.role === "ready" && gs.readyVariantId) take(gs.readyVariantId, gs.quantity);
      const box = templates.find((t) => t.id === gs.templateId)?.boxSku;
      if (box) take(`box:${box}`, gs.quantity);
    }
  }
  return out;
}

/**
 * Wizard rows after a set is applied: the set's rows replace its old rows
 * (`oldIds`). An edited set stays where it was; a new set (picked on a plain
 * row) goes after every other line — the picked row moves down with it, so
 * sets read in the order they were added (A, B, C), not newest first.
 */
export function placeGiftSetRows<T extends { id: string }>(
  prev: readonly T[],
  oldIds: readonly string[],
  groupRows: readonly T[],
  keptLeftovers: readonly T[],
  opts: { firstOld: number; isNewSet: boolean },
): T[] {
  const rest = prev.filter((x) => !oldIds.includes(x.id));
  if (opts.isNewSet) return [...rest, ...groupRows, ...keptLeftovers];
  const at = Math.max(0, Math.min(opts.firstOld, rest.length));
  return [...rest.slice(0, at), ...groupRows, ...keptLeftovers, ...rest.slice(at)];
}

/** Edit mode: the ledger's held units per set group (`GiftSetStockHeld` rows) → `savedHeld` of {@link giftSetReservedStock}. */
export function giftSetSavedHeldMap(
  held: ReadonlyArray<{ setGroupId: string; variantId: string; sku: string; quantity: number }>,
): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const h of held) {
    const m = out.get(h.setGroupId) ?? new Map<string, number>();
    m.set(h.variantId, (m.get(h.variantId) ?? 0) + h.quantity);
    if (h.sku) m.set(`box:${h.sku}`, (m.get(`box:${h.sku}`) ?? 0) + h.quantity);
    out.set(h.setGroupId, m);
  }
  return out;
}

/** Alt text of a set item photo: the item with its colour («Набор: ручка + блокнот + термос · красный»), so the colour variants differ. */
export function giftSetItemAlt(
  i: { name: string; itemNames?: { ru?: string | null } | null; variantLabel?: string | null },
  colour?: string | null,
): string {
  const name = i.itemNames?.ru ?? i.name;
  const c = i.variantLabel ?? colour ?? null;
  return c && c !== name ? `${name} · ${c}` : name;
}

// ─── Swatches and short names ───────────────────────────────────────────────────

/** Colour words (Russian stems, then a few Romanian / English) → swatch colour. Order matters: «серебр» before «сер». */
const COLOUR_WORDS: readonly [RegExp, string][] = [
  [/(^|[^а-яё])(бел)/i, "#ffffff"],
  [/(^|[^а-яё])(ч[её]рн)/i, "#1f1f1f"],
  [/(^|[^а-яё])(серебр)/i, "#c0c0c0"],
  [/(^|[^а-яё])(сер[ыао])/i, "#9ca3af"],
  [/(^|[^а-яё])(голуб)/i, "#38bdf8"],
  [/(^|[^а-яё])(син)/i, "#1d4ed8"],
  [/(^|[^а-яё])(красн)/i, "#dc2626"],
  [/(^|[^а-яё])(бордо|бордов)/i, "#7f1d1d"],
  [/(^|[^а-яё])(зел[её]н)/i, "#16a34a"],
  [/(^|[^а-яё])(бирюз)/i, "#14b8a6"],
  [/(^|[^а-яё])(ж[её]лт)/i, "#facc15"],
  [/(^|[^а-яё])(оранж)/i, "#f97316"],
  [/(^|[^а-яё])(розов)/i, "#f472b6"],
  [/(^|[^а-яё])(золот)/i, "#c9a227"],
  [/(^|[^а-яё])(фиолет|сиренев)/i, "#7c3aed"],
  [/(^|[^а-яё])(коричн)/i, "#7c4a2d"],
  [/\b(white|alb)/i, "#ffffff"],
  [/\b(black|negru|neagr)/i, "#1f1f1f"],
  [/\b(blue|albastr)/i, "#1d4ed8"],
  [/\b(red|roșu|rosu)/i, "#dc2626"],
  [/\b(green|verde)/i, "#16a34a"],
  [/\b(yellow|galben)/i, "#facc15"],
  [/\b(gold|auriu)/i, "#c9a227"],
  [/\b(grey|gray|gri)\b/i, "#9ca3af"],
  [/\b(pink|roz)\b/i, "#f472b6"],
  [/\b(orange|portocaliu)/i, "#f97316"],
];

/** Swatch colour named in a text («Ручка синяя» → blue), or null. */
export function colourFromName(text: string | null | undefined): string | null {
  if (!text) return null;
  for (const [re, hex] of COLOUR_WORDS) if (re.test(text)) return hex;
  return null;
}

function hexSaturation(hex: string): number | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = Number.parseInt(m[1]!, 16);
  const r = (n >> 16) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

/**
 * Swatch of a stock variant in the set dialog. A real colour (a chromatic
 * `colorHex`, e.g. a notebook cover) wins; a neutral one (white mug body,
 * the default black pen body) gives way to the colour in the name («Кружка
 * … — красная», «Ручка белая»), else the hex, else light grey.
 */
export function giftSetSwatchHex(item: Pick<UvStockItemJson, "colorHex" | "variantLabel" | "itemNames" | "name">): string {
  const hex = item.colorHex && /^#[0-9a-f]{6}$/i.test(item.colorHex) ? item.colorHex : null;
  if (hex && (hexSaturation(hex) ?? 0) > 0.25) return hex;
  const named = colourFromName(item.variantLabel) ?? colourFromName(item.itemNames.ru) ?? colourFromName(item.name);
  return named ?? hex ?? "#e5e7eb";
}

/**
 * Short option names for one picker: the variant label, else the item name
 * without the words every option shares («Кружка цветная внутри и ручка
 * 330 мл — красная» → «красная», «Ручка синяя» → «синяя»).
 */
export function giftSetShortNames(
  items: readonly Pick<UvStockItemJson, "id" | "variantLabel" | "itemNames" | "name">[],
): Map<string, string> {
  const full = items.map((i) => i.variantLabel?.trim() || i.itemNames.ru?.trim() || i.name);
  const words = full.map((f) => f.split(/\s+/).filter(Boolean));
  const common =
    items.length > 1
      ? new Set(words[0]!.map((w) => w.toLowerCase()).filter((w) => words.every((ws) => ws.some((x) => x.toLowerCase() === w))))
      : new Set<string>();
  const out = new Map<string, string>();
  items.forEach((it, k) => {
    const rest = words[k]!.filter((w) => !common.has(w.toLowerCase()) && !/^[—–-]$/.test(w)).join(" ");
    out.set(it.id, rest || full[k]!);
  });
  return out;
}

// ─── Dissolving an assembled set ────────────────────────────────────────────────

/**
 * An assembled set is a promo combo of ordinary rows: a row may change to any
 * stock item of its own type (another mug / notebook / pen) and stay in the
 * set. Anything else — another product type, the client's own item — takes
 * the row out of the set, and the set dissolves ({@link dissolveGiftSetAssigns}).
 * Ready sets (C) never take free changes (their rows have no product picker).
 */
export function giftSetRowKeepsSet(
  gs: Pick<GiftSetRowAssign, "role">,
  next: { productType: string; stockItem: boolean },
): boolean {
  if (gs.role === "ready") return false;
  return next.productType === gs.role && next.stockItem;
}

/**
 * Wizard rows after a set dissolves (one item row removed or changed to
 * another type): every row of the group leaves the set and goes back to its
 * normal price (`linePriceStr` cleared → the row's own price, as if added on
 * its own). The set's box row is derived from the group, so it goes too —
 * nothing is written off for it. `removedSlotId` is dropped from the result.
 */
export function dissolveGiftSetAssigns<A extends { giftSet?: GiftSetRowAssign | null; linePriceStr: string }>(
  assigns: Readonly<Record<string, A>>,
  groupId: string,
  removedSlotId?: string | null,
): Record<string, A> {
  const out: Record<string, A> = {};
  for (const [id, a] of Object.entries(assigns)) {
    if (id === removedSlotId) continue;
    out[id] = a.giftSet?.groupId === groupId ? { ...a, giftSet: null, linePriceStr: "" } : a;
  }
  return out;
}

import { effectivePrintMethods, PrintMethod } from "./printMethods";
import { StockCategoryKind, StockUnit } from "./kinds";
import { MUGS_CATEGORY_CODE } from "@/lib/sublimation/sublimationConstants";

/**
 * «Состав» of a stock variant: the one other variant that leaves the stock with
 * every piece of it (pillow cover → insert) and how many. Rules shared by the
 * stock API, the item card and the seed script. Pure.
 *
 * One level only: the component has none of its own and the owner is nobody's
 * component, so cycles cannot exist. Order lines copy the link into their
 * snapshot (`SublimationItemSnapshot.component`) and take stock from there.
 */

export const MAX_COMPONENT_QUANTITY = 100;

/** Finished pieces that can be put together: whole sets of both balances, never below zero. */
export function assemblableQuantity(ownStock: number, componentStock: number, perPiece: number): number {
  const sets: number = perPiece > 0 ? Math.floor(componentStock / perPiece + 1e-9) : 0;
  return Math.max(0, Math.min(Math.floor(ownStock + 1e-9), sets));
}

/** Balance a shop or a form may promise: whole sets with the component; an untracked balance (null) stays null. */
export function finishedStock(
  ownStock: number | null,
  component: { stock: number | null; perPiece: number } | null,
): number | null {
  if (ownStock == null || component?.stock == null) return ownStock;
  return assemblableQuantity(ownStock, component.stock, component.perPiece);
}

/** Cost of one finished piece: both goods; null when neither cost is known, `partial` when one is missing. */
export function assembledUnitCost(
  ownCost: number | null,
  componentCost: number | null,
  perPiece: number,
): { total: number; partial: boolean } | null {
  if (ownCost == null && componentCost == null) return null;
  return {
    total: Math.round(((ownCost ?? 0) + (componentCost ?? 0) * perPiece) * 100) / 100,
    partial: ownCost == null || componentCost == null,
  };
}

export type ComponentItemFacts = {
  printMethods?: readonly string[] | null;
  category: { code: string; kind: string; unit: string; printMethods: readonly string[] };
};

/**
 * Items whose order lines take the component: printed by sublimation only.
 * Mugs have their own order line and UV / DTF lines take the item alone, so a
 * link there would be ignored.
 */
export function itemTakesComponent(item: ComponentItemFacts): boolean {
  const methods: PrintMethod[] = effectivePrintMethods(item);
  return (
    item.category.unit === StockUnit.Pieces &&
    item.category.code !== MUGS_CATEGORY_CODE &&
    methods.length === 1 &&
    methods[0] === PrintMethod.Sublimation
  );
}

/**
 * Items that may be a component: counted in pieces, not a printer consumable
 * and not printed on — a printable item would be offered in orders and on the
 * site as a product of its own.
 */
export function itemCanBeComponent(item: ComponentItemFacts): boolean {
  return (
    item.category.unit === StockUnit.Pieces &&
    item.category.kind !== StockCategoryKind.Consumable &&
    effectivePrintMethods(item).length === 0
  );
}

export type VariantComponentProblem =
  | "component_self"
  | "component_not_found"
  | "component_nested"
  | "component_not_allowed"
  | "component_owner_not_supported";

/** Why a link cannot be saved, or null. `ownerVariantId` null = a variant being created. */
export function variantComponentProblem(link: {
  ownerVariantId: string | null;
  owner: ComponentItemFacts;
  /** The owner itself is a component of some variant. */
  ownerIsComponent: boolean;
  componentVariantId: string;
  component: { item: ComponentItemFacts; hasComponent: boolean } | null;
}): VariantComponentProblem | null {
  if (link.ownerVariantId === link.componentVariantId) return "component_self";
  if (!link.component) return "component_not_found";
  if (link.ownerIsComponent || link.component.hasComponent) return "component_nested";
  if (!itemCanBeComponent(link.component.item)) return "component_not_allowed";
  if (!itemTakesComponent(link.owner)) return "component_owner_not_supported";
  return null;
}

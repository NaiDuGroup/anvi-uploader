import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { StockApiError } from "./apiRoute";
import {
  itemCanBeComponent,
  itemTakesComponent,
  variantComponentProblem,
  type ComponentItemFacts,
} from "./variantComponent";

/** Database side of «Состав» (`variantComponent.ts`): checks of the stock routes. */

export const COMPONENT_CATEGORY_SELECT = { code: true, kind: true, unit: true, printMethods: true } as const;

const ITEM_FACTS_SELECT = {
  printMethods: true,
  category: { select: COMPONENT_CATEGORY_SELECT },
} satisfies Prisma.StockItemSelect;

/** Refuse a link that cannot work (itself, nested, printable component…) with its own error code. */
export async function assertVariantComponent(
  /** `id` null = a variant being created. */
  owner: { id: string | null; item: ComponentItemFacts },
  componentVariantId: string,
): Promise<void> {
  const [component, usedBy] = await Promise.all([
    prisma.stockVariant.findUnique({
      where: { id: componentVariantId },
      select: { componentVariantId: true, item: { select: ITEM_FACTS_SELECT } },
    }),
    owner.id ? prisma.stockVariant.count({ where: { componentVariantId: owner.id } }) : 0,
  ]);
  const problem = variantComponentProblem({
    ownerVariantId: owner.id,
    owner: owner.item,
    ownerIsComponent: usedBy > 0,
    componentVariantId,
    component: component ? { item: component.item, hasComponent: component.componentVariantId != null } : null,
  });
  if (problem) throw new StockApiError(400, problem);
}

/** A variant (or any variant of an item) that other items take cannot be deleted. */
export async function assertNotComponent(where: { id: string } | { itemId: string }): Promise<void> {
  const owner = await prisma.stockVariant.findFirst({
    where: { component: where },
    select: { sku: true },
  });
  if (owner) throw new StockApiError(409, "used_as_component", { skus: [owner.sku] });
}

/**
 * Print methods (or the category kind) are about to change: links that would
 * stop working — an item with a component that is no longer sublimation only,
 * a component that becomes printable — are refused, so stock keeps adding up.
 */
export async function assertComponentLinksKept(
  scope: { itemId: string } | { categoryId: string },
  next: { itemMethods?: readonly string[]; categoryMethods?: readonly string[]; categoryKind?: string },
): Promise<void> {
  const linked = await prisma.stockVariant.findMany({
    where: {
      item: "itemId" in scope ? { id: scope.itemId } : { categoryId: scope.categoryId },
      OR: [{ componentVariantId: { not: null } }, { componentOf: { some: {} } }],
    },
    select: { sku: true, componentVariantId: true, item: { select: ITEM_FACTS_SELECT } },
  });
  for (const v of linked) {
    const item: ComponentItemFacts = {
      printMethods: next.itemMethods ?? v.item.printMethods,
      category: {
        ...v.item.category,
        printMethods: next.categoryMethods ?? v.item.category.printMethods,
        kind: next.categoryKind ?? v.item.category.kind,
      },
    };
    const ok: boolean = v.componentVariantId != null ? itemTakesComponent(item) : itemCanBeComponent(item);
    if (!ok) throw new StockApiError(409, "component_link_conflict", { skus: [v.sku] });
  }
}

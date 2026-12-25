/**
 * «Категория расхода» of a purchase invoice (bookkeeping stage 3). One fixed list,
 * one category per invoice; stage 5 (profit) groups purchases by it. Pure.
 */
import type { Locale } from "@/lib/i18n/types";

export const EXPENSE_CATEGORIES = [
  "materials",
  "resale",
  "fuel",
  "telecom",
  "rent",
  "repair_equipment",
  "advertising",
  "services",
  "office",
  "other",
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

/** Stock goes in as materials unless said otherwise. */
export const DEFAULT_STOCK_CATEGORY: ExpenseCategory = "materials";

export function isExpenseCategory(v: unknown): v is ExpenseCategory {
  return typeof v === "string" && (EXPENSE_CATEGORIES as readonly string[]).includes(v);
}

const LABELS: Record<Locale, Record<ExpenseCategory, string>> = {
  ru: {
    materials: "Материалы для производства",
    resale: "Товар для перепродажи",
    fuel: "Топливо",
    telecom: "Связь и интернет",
    rent: "Аренда",
    repair_equipment: "Ремонт и оборудование",
    advertising: "Реклама",
    services: "Услуги",
    office: "Канцелярия и хозтовары",
    other: "Прочее",
  },
  ro: {
    materials: "Materiale pentru producție",
    resale: "Marfă pentru revânzare",
    fuel: "Combustibil",
    telecom: "Telefonie și internet",
    rent: "Chirie",
    repair_equipment: "Reparații și echipament",
    advertising: "Publicitate",
    services: "Servicii",
    office: "Papetărie și gospodărie",
    other: "Altele",
  },
  en: {
    materials: "Production materials",
    resale: "Goods for resale",
    fuel: "Fuel",
    telecom: "Phone and internet",
    rent: "Rent",
    repair_equipment: "Repairs and equipment",
    advertising: "Advertising",
    services: "Services",
    office: "Office and household supplies",
    other: "Other",
  },
};

export function expenseCategoryLabel(category: ExpenseCategory, locale: Locale): string {
  return (LABELS[locale] ?? LABELS.ru)[category];
}

export function expenseCategoryLabels(locale: Locale): Record<ExpenseCategory, string> {
  return LABELS[locale] ?? LABELS.ru;
}

/**
 * The category an invoice counts under: its own, else «materials» when some line
 * went to stock, else none (not decided yet).
 */
export function effectiveExpenseCategory(
  stored: string | null | undefined,
  postedToStockLines: number,
): ExpenseCategory | null {
  if (isExpenseCategory(stored)) return stored;
  return postedToStockLines > 0 ? DEFAULT_STOCK_CATEGORY : null;
}

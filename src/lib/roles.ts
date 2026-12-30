/** Studio admin + workshop (full studio parity) + superadmin. */
const ADMIN_ROLES = new Set(["admin", "superadmin", "workshop"]);

export function isAdmin(role: string): boolean {
  return ADMIN_ROLES.has(role);
}

/** «Объединить в один заказ»: studio admin + super admin; not the workshop login, never customers. */
export function canMergeOrders(role: string): boolean {
  return role === "admin" || role === "superadmin";
}

/**
 * «Лаборатория»: send photos to the outside lab and receive them. Studio admin +
 * super admin: the lab is between the studio and the lab; never the workshop login or customers.
 */
export function canUsePhotoLab(role: string): boolean {
  return role === "admin" || role === "superadmin";
}

export function isSuperAdmin(role: string): boolean {
  return role === "superadmin";
}

/** Physical mug SKU catalog: workshop + super admin only (not studio «admin»). */
export function canManageMugCatalog(role: string): boolean {
  return role === "workshop" || role === "superadmin";
}

/** Incoming supplier invoices → stock receipts: lives in Bookkeeping, super admin only. */
export function canManagePurchases(role: string): boolean {
  return isSuperAdmin(role);
}

/** «Склад → Импорт» (documents, costs, posting, reports): workshop admin + super admin. */
export function canManageImports(role: string): boolean {
  return role === "workshop" || role === "superadmin";
}

/**
 * Read-only list of large-format roll materials (order wizard + catalog screens).
 * Studio `admin` needs this for LF orders; POST/PATCH/DELETE stay `canManageMugCatalog`-only where applicable.
 */
export function canListLargeFormatMaterials(role: string): boolean {
  return isAdmin(role) || canManageMugCatalog(role);
}

/** Physical notebook SKU catalog: workshop + super admin only (not studio «admin»). */
export function canManageNotebookCatalog(role: string): boolean {
  return role === "workshop" || role === "superadmin";
}

/** Physical pen SKU catalog: admin + workshop + superadmin (unlike mug/notebook). */
export function canManagePenCatalog(role: string): boolean {
  return isAdmin(role);
}

/**
 * True when the account's stored role string is `workshop` (badge / nav chrome).
 * Capability checks should use `isAdmin` — workshop has studio-admin parity.
 */
export function isWorkshopOnly(role: string): boolean {
  return role === "workshop";
}

/**
 * «Библиотека макетов»: edit title / tags / owner, archive, restore, delete.
 * All staff (admin, superadmin, workshop) — the owner wants the workshop to edit too.
 */
export function canManageLibrary(role: string): boolean {
  return isAdmin(role);
}

/** Customer-portal account (role lives on the same `users` table). */
export function isCustomer(role: string): boolean {
  return role === "customer";
}

/**
 * Outsourced accountant: signs in to /admin, sees only «Бухгалтерия» (read-only) and answers
 * «Вопросы бухгалтеру». Never staff: `isAdmin` / `getSessionUser` exclude it. See `src/lib/accountantAccess.ts`.
 */
export const ACCOUNTANT_ROLE = "accountant";

export function isAccountant(role: string): boolean {
  return role === ACCOUNTANT_ROLE;
}

/** «Бухгалтерия» pages and their read-only GET APIs: super admin + accountant. */
export function canViewBookkeeping(role: string): boolean {
  return isSuperAdmin(role) || isAccountant(role);
}

/**
 * «Напомнить» (payment reminders) + «Контакты для напоминаний»: super admin only. Studio «admin»
 * does not see «Бухгалтерия» at all (`canViewBookkeeping`); the accountant only reads.
 */
export function canSendDebtReminders(role: string): boolean {
  return isSuperAdmin(role);
}

/** «Вопросы бухгалтеру»: create / edit / close questions (the owner side): studio admin + super admin. */
export function canManageAccountantQuestions(role: string): boolean {
  return role === "admin" || isSuperAdmin(role);
}

/** «Вопросы бухгалтеру»: read the list / a question and post to its thread. */
export function canReadAccountantQuestions(role: string): boolean {
  return canManageAccountantQuestions(role) || isAccountant(role);
}

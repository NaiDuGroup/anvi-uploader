import type { TranslationDictionary } from "@/lib/i18n/types";

/**
 * Human label of a `User.role` string. Unknown roles show as typed — never as
 * «Админ студии», so a cabinet login can't pass for staff on screen.
 */
export function roleLabel(role: string, t: Pick<TranslationDictionary, "admin">): string {
  switch (role) {
    case "admin":
      return t.admin.roleAdmin;
    case "superadmin":
      return t.admin.roleSuperAdmin;
    case "workshop":
      return t.admin.roleWorkshop;
    case "accountant":
      return t.admin.roleAccountant;
    case "customer":
      return t.admin.roleCustomer;
    default:
      return role;
  }
}

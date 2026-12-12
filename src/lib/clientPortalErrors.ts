import type { TranslationDictionary } from "@/lib/i18n/types";

/** Server error of «Создать кабинет» → a translated message (the raw text only for unknown errors). */
export function portalCreateErrorText(t: TranslationDictionary, status: number, raw?: string): string {
  const text = raw ?? "";
  if (/valid phone/i.test(text)) return t.admin.clientsPortalErrNeedPhone;
  if (/already exists for this client/i.test(text)) return t.admin.clientsPortalErrExists;
  if (/phone already exists|identifier already exists/i.test(text)) return t.admin.clientsPortalErrPhoneTaken;
  if (status === 400 && /validation/i.test(text)) return t.admin.clientsPortalErrPassword;
  if (status === 401) return t.admin.clientsUnauthorized;
  if (status === 403) return t.admin.clientsPortalErrForbidden;
  if (status === 404) return t.admin.clientsPortalErrNotFound;
  return text ? `${t.admin.clientsPortalCreateFailed} (${text})` : t.admin.clientsPortalCreateFailed;
}

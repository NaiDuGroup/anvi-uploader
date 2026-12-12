import { describe, expect, it } from "vitest";
import { ru } from "@/lib/i18n/ru";
import { portalCreateErrorText } from "./clientPortalErrors";

describe("portalCreateErrorText", () => {
  it("maps the portal-account route errors to translated text", () => {
    const f = (status: number, raw?: string) => portalCreateErrorText(ru, status, raw);
    expect(f(400, "Client must have a valid phone before a portal account can be created")).toBe(ru.admin.clientsPortalErrNeedPhone);
    expect(f(409, "Portal account already exists for this client")).toBe(ru.admin.clientsPortalErrExists);
    expect(f(409, "A user account with this phone already exists")).toBe(ru.admin.clientsPortalErrPhoneTaken);
    expect(f(400, "Validation failed")).toBe(ru.admin.clientsPortalErrPassword);
    expect(f(403, "Forbidden: superadmin only")).toBe(ru.admin.clientsPortalErrForbidden);
    expect(f(404, "Client not found")).toBe(ru.admin.clientsPortalErrNotFound);
  });

  it("keeps unknown server text only as a fallback detail", () => {
    expect(portalCreateErrorText(ru, 500, "boom")).toBe(`${ru.admin.clientsPortalCreateFailed} (boom)`);
    expect(portalCreateErrorText(ru, 500)).toBe(ru.admin.clientsPortalCreateFailed);
  });
});

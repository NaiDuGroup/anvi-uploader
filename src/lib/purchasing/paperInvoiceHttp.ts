/**
 * «Бумажная накладная» API helpers: who may write, how errors look, multipart parsing.
 * Writes: super admin + studio admin (`admin`). The accountant never reaches a write here
 * (the middleware answers ACCOUNTANT_READ_ONLY_ERROR; `getSessionUser` excludes the role).
 */
import { NextResponse } from "next/server";
import type { User } from "@prisma/client";
import { ZodError } from "zod";
import { getBookkeepingSessionUser, getSessionUser } from "@/lib/auth";
import { canViewBookkeeping, isSuperAdmin } from "@/lib/roles";
import { actorOf, type AuditActor } from "@/lib/settlements/audit";
import { PAPER_ERROR_TEXT, PAPER_MAX_PHOTOS, type PaperErrorCode } from "./paperInvoiceCore";
import { PaperInvoiceError, storePaperInvoicePhoto } from "./paperInvoices";

export function canWritePaperInvoices(role: string): boolean {
  return role === "admin" || isSuperAdmin(role);
}

export function errorResponse(code: PaperErrorCode, status: number, extra: Record<string, unknown> = {}): NextResponse {
  return NextResponse.json({ error: code, message: PAPER_ERROR_TEXT[code], ...extra }, { status });
}

export async function requirePaperWriter(): Promise<{ user: User; actor: AuditActor } | { response: NextResponse }> {
  const user = await getSessionUser();
  if (!user) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!canWritePaperInvoices(user.role)) return { response: errorResponse("forbidden", 403) };
  return { user, actor: actorOf(user)! };
}

export async function requirePaperSuperAdmin(): Promise<{ user: User; actor: AuditActor } | { response: NextResponse }> {
  const user = await getSessionUser();
  if (!user) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!isSuperAdmin(user.role)) return { response: errorResponse("forbidden", 403) };
  return { user, actor: actorOf(user)! };
}

/** GET: writers + the accountant (read-only). */
export async function requirePaperReader(): Promise<{ user: User } | { response: NextResponse }> {
  const user = await getBookkeepingSessionUser();
  if (!user) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!canWritePaperInvoices(user.role) && !canViewBookkeeping(user.role)) return { response: errorResponse("forbidden", 403) };
  return { user };
}

/** The most precise code of a validation error (future date, IDNO, photo key), else «invalid_body». */
export function zodPaperErrorCode(error: ZodError): PaperErrorCode {
  const messages = new Set(error.issues.map((i) => i.message));
  for (const code of ["future_day", "invalid_idno", "invalid_photo_key"] as const) if (messages.has(code)) return code;
  return "invalid_body";
}

/** Any thrown error → a JSON answer (Russian `message` for the toast). */
export function handlePaperError(error: unknown, where: string): NextResponse {
  if (error instanceof PaperInvoiceError) {
    return errorResponse(error.code, error.status, error.warnings.length ? { warnings: error.warnings } : {});
  }
  if (error instanceof ZodError) {
    return errorResponse(zodPaperErrorCode(error), 400, { details: error.flatten() });
  }
  console.error(`${where}:`, error);
  return errorResponse("failed", 500);
}

/**
 * Body of a create / edit request: JSON, or multipart/form-data with the same fields
 * (`payment` as JSON text or `paymentMode` + `cashSource` + `paidAt`) and up to 10 files
 * in `photos` (stored under `paper-invoices/<idno>/`, appended to `photoKeys`).
 * Note: a Vercel function takes at most ~4.5 MB of body — big photo sets go through
 * the presigned upload (`POST …/paper/photos`) and `photoKeys`.
 */
export async function readPaperBody(request: Request): Promise<Record<string, unknown>> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("multipart/form-data")) {
    const body = await request.json().catch(() => null);
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  }
  const form = await request.formData();
  const out: Record<string, unknown> = {};
  const str = (k: string): string | undefined => {
    const v = form.get(k);
    return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
  };
  for (const k of ["supplierIdno", "supplierName", "number", "issueDate", "totalAmount", "vatMode", "vatAmount", "note"]) {
    const v = str(k);
    if (v !== undefined) out[k] = v;
  }
  if (str("force") === "true" || str("force") === "1") out.force = true;
  const paymentRaw = str("payment");
  if (paymentRaw) {
    try {
      out.payment = JSON.parse(paymentRaw);
    } catch {
      out.payment = { mode: paymentRaw };
    }
  } else if (str("paymentMode")) {
    out.payment = { mode: str("paymentMode"), source: str("cashSource"), paidAt: str("paidAt") };
  }
  const keys = form.getAll("photoKeys").filter((v): v is string => typeof v === "string" && v.trim() !== "");
  const files = form.getAll("photos").filter((v): v is File => typeof v === "object" && v !== null && "arrayBuffer" in v);
  if (keys.length + files.length > PAPER_MAX_PHOTOS) throw new PaperInvoiceError("photo_count", 400);
  if (files.length > 0) {
    const idno = typeof out.supplierIdno === "string" ? out.supplierIdno : "unknown";
    for (const f of files) {
      keys.push(
        await storePaperInvoicePhoto({
          idno,
          fileName: f.name || "photo.jpg",
          contentType: f.type || null,
          data: Buffer.from(await f.arrayBuffer()),
        }),
      );
    }
  }
  if (keys.length > 0 || files.length > 0) out.photoKeys = keys;
  return out;
}

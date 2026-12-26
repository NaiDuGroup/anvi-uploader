/**
 * Request parsing + error mapping for the stage 4 payment order routes.
 * Only invoice ids and per-supplier choices are read from the browser.
 */
import { NextResponse } from "next/server";
import type { PaymentRowChoice } from "./supplierPayments";
import { SupplierPaymentError } from "./supplierPaymentsLoad";

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.length <= max ? v : null);

export function parseInvoiceIds(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const ids = [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 64))];
  return ids.length > 0 && ids.length <= 500 ? ids : null;
}

/**
 * «Оплатить ещё раз»: invoice ids («похоже, уже оплачена») the person chose to pay
 * anyway, one by one. Missing / bad → none (the plan then blocks such invoices).
 */
export function parsePayAgain(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 64))].slice(0, 500);
}

/** Per-supplier choices; any amount / IBAN / BIC / name fields are ignored (server computes them). */
export function parseChoices(v: unknown): PaymentRowChoice[] {
  if (!Array.isArray(v)) return [];
  const out: PaymentRowChoice[] = [];
  for (const raw of v.slice(0, 500)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const idno = str(r.idno, 32);
    if (!idno) continue;
    out.push({
      idno,
      purpose: str(r.purpose, 2000),
      paymentType: r.paymentType === "URGENT" ? "URGENT" : "NORMAL",
      paymentDate: str(r.paymentDate, 10),
      amountMode: r.amountMode === "balance" ? "balance" : r.amountMode === "invoices" ? "invoices" : null,
    });
  }
  return out;
}

export function paymentErrorResponse(error: unknown, label: string): NextResponse {
  if (error instanceof SupplierPaymentError) {
    const status =
      error.code === "not_found" ? 404 : error.code === "not_configured" || error.code === "in_order" || error.code === "not_cancelable" ? 409 : 400;
    return NextResponse.json(
      { error: error.code, ...(error.plan ? { plan: error.plan } : {}), ...(error.documents ? { documents: error.documents } : {}) },
      { status },
    );
  }
  console.error(`${label}:`, error);
  return NextResponse.json({ error: "Failed" }, { status: 500 });
}

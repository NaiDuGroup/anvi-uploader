import { NextRequest, NextResponse } from "next/server";
import { getBookkeepingSessionUser, getSessionUser } from "@/lib/auth";
import { canViewBookkeeping, canManagePurchases } from "@/lib/roles";
import { InvoiceListFilter, listPurchaseInvoices } from "@/lib/purchasing/purchaseQueries";
import { syncPurchaseInvoices } from "@/lib/purchasing/syncPurchaseInvoices";
import { PurchaseSyncFailure, type PurchaseSyncErrorResponse } from "@/lib/purchasing/dto";
import { classifySyncFailure, syncFailureDetail } from "@/lib/purchasing/syncFailure";

export const runtime = "nodejs";
export const maxDuration = 300;

/** Incoming supplier invoices (open by default; `?filter=all` for history; `?supplier=<IDNO>` one supplier). */
export async function GET(request: NextRequest) {
  const user = await getBookkeepingSessionUser();
  if (!user || !canViewBookkeeping(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const filter: InvoiceListFilter =
    request.nextUrl.searchParams.get("filter") === InvoiceListFilter.All
      ? InvoiceListFilter.All
      : InvoiceListFilter.Open;
  const supplier = request.nextUrl.searchParams.get("supplier")?.trim() || null;
  if (supplier && !/^[0-9A-Za-z]{4,20}$/.test(supplier)) {
    return NextResponse.json({ error: "invalid_supplier" }, { status: 400 });
  }
  try {
    return NextResponse.json(await listPurchaseInvoices(filter, supplier));
  } catch (error) {
    console.error("purchase invoices list:", error);
    if (classifySyncFailure(error) === PurchaseSyncFailure.DatabaseSchemaOutdated) {
      return NextResponse.json(
        { error: PurchaseSyncFailure.DatabaseSchemaOutdated, hint: "Run: npm run db:prepare" },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}

/** «Check now»: pull new invoices from e-Factura and auto-post trusted lines. */
export async function POST() {
  const user = await getSessionUser();
  if (!user || !canManagePurchases(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    return NextResponse.json(await syncPurchaseInvoices());
  } catch (error) {
    console.error("purchase invoices sync:", error);
    const reason: PurchaseSyncFailure = classifySyncFailure(error);
    const body: PurchaseSyncErrorResponse = {
      error: "sync_failed",
      reason,
      detail: syncFailureDetail(error),
    };
    return NextResponse.json(body, {
      status: reason === PurchaseSyncFailure.DatabaseSchemaOutdated ? 503 : 502,
    });
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { requireBookkeepingReader } from "@/lib/settlements/guard";
import { isExpenseCategory } from "@/lib/purchasing/expenseCategories";
import { isBankKind } from "@/lib/bookkeeping/bankKinds";
import { parseResultsPeriod } from "@/lib/bookkeeping/results";
import { loadBankDetail, loadPurchaseDetail, loadResults } from "@/lib/bookkeeping/resultsLoad";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * «Итоги» (stage 5), super admin + accountant read.
 * `?from&to` (YYYY-MM-DD) → profit by month, money by bank, top clients.
 * Drill-down: `&detail=bank&kind=<BankKind>` or `&detail=purchases&category=<key|none>`.
 */
export async function GET(request: NextRequest) {
  const g = await requireBookkeepingReader();
  if ("response" in g) return g.response;
  const q = request.nextUrl.searchParams;
  const period = parseResultsPeriod(q.get("from"), q.get("to"));
  const detail = q.get("detail");
  try {
    if (detail === "bank") {
      const kind = q.get("kind");
      if (!isBankKind(kind)) return NextResponse.json({ error: "invalid_kind" }, { status: 400 });
      return NextResponse.json(await loadBankDetail(period, kind));
    }
    if (detail === "purchases") {
      const category = q.get("category") ?? "none";
      if (category !== "none" && !isExpenseCategory(category)) {
        return NextResponse.json({ error: "invalid_category" }, { status: 400 });
      }
      return NextResponse.json(await loadPurchaseDetail(period, category));
    }
    if (detail) return NextResponse.json({ error: "invalid_detail" }, { status: 400 });
    return NextResponse.json(await loadResults(period));
  } catch (error) {
    console.error("GET /api/admin/bookkeeping/results:", error);
    return NextResponse.json({ error: "Failed to build results" }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf } from "@/lib/settlements/audit";
import { isSupplierRuleMode } from "@/lib/purchasing/supplierRules";
import { applySupplierRule, SupplierRuleError } from "@/lib/purchasing/supplierRulesApply";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * `{ key, mode: "expense" | "stock" | "mixed" | null, expenseCategory?, note?, dryRun? }`.
 * Sets (null: removes) a supplier rule and applies it to the supplier's open
 * purchase lines at once; `dryRun` only counts. Super admin only.
 */
export async function POST(request: NextRequest) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  const key = typeof body.key === "string" ? body.key : "";
  const mode = body.mode === null ? null : isSupplierRuleMode(body.mode) ? body.mode : undefined;
  if (mode === undefined) return NextResponse.json({ error: "invalid_mode" }, { status: 400 });
  const category = body.expenseCategory === undefined || body.expenseCategory === null ? null : body.expenseCategory;
  if (category !== null && typeof category !== "string") return NextResponse.json({ error: "invalid_category" }, { status: 400 });
  try {
    const result = await applySupplierRule({
      key,
      mode,
      expenseCategory: category,
      note: typeof body.note === "string" ? body.note : null,
      actor: actorOf(g.user),
      dryRun: body.dryRun === true,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof SupplierRuleError) {
      return NextResponse.json({ error: error.code }, { status: error.code === "not_found" ? 404 : 400 });
    }
    console.error("POST /api/admin/bookkeeping/supplier-rules:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}

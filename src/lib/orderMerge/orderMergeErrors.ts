import { NextResponse } from "next/server";
import { orderMergeRu } from "@/lib/i18n/orderMerge/ru";
import { orderHash } from "./orderHash";
import type { MergeProblem } from "./orderMergeRules";
import { ORDER_EDIT_STALE_CODE, type OrderMergeError } from "./orderMergeServer";

/** Plain Russian text of the refusals (the dialog shows them in the user's language by `problems`). */
export function mergeProblemsText(problems: readonly MergeProblem[]): string {
  return problems.map((p) => orderMergeRu.problems[p.code](p.orderNumbers.map(orderHash).join(", "))).join(" ");
}

export function mergeErrorResponse(error: OrderMergeError): NextResponse {
  return NextResponse.json(
    {
      error: error.code === "changed" ? orderMergeRu.changed : mergeProblemsText(error.problems),
      code: error.code,
      problems: error.problems,
    },
    { status: 409 },
  );
}

/** An edit form opened before the merge: saving it would drop the merged-in lines. */
export function editStaleResponse(): NextResponse {
  return NextResponse.json({ error: orderMergeRu.editStale, code: ORDER_EDIT_STALE_CODE }, { status: 409 });
}

/** A write reached an order that was merged into another one meanwhile. */
export function mergedAwayResponse(): NextResponse {
  return NextResponse.json({ error: orderMergeRu.orderGone, code: "order_merged" }, { status: 409 });
}

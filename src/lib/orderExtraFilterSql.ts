import { Prisma } from "@prisma/client";
import type { OrderExtraFilters, OrderLabFilter } from "./orderExtraFilterParams";
import { uvDtfNotebookLineSql } from "./notebook/uvDtfNotebookSql";

/**
 * UV-DTF stickers inside `order_lines` (alias `ol`): the same rule as the line
 * type icon / workshop board section (`lineTypeKey` → "uv_dtf"): a UV line with
 * technique «transfer» or the storefront sticker source. COALESCE keeps
 * `NOT (…)` true for lines without the JSON keys.
 */
const UV_DTF_LINE_SQL = Prisma.sql`(COALESCE(ol.uv_line_data->>'technique', '') = 'transfer' OR COALESCE(ol.uv_line_data->>'source', '') = 'stickers')`;

/**
 * «Тип продукции»: an order matches when ANY of its lines has a picked type
 * (so "mixed" orders are found by their lines). Every live order has lines
 * (checked on the prod copy: 0 without), so `orders.product_type` is not read.
 */
export function orderTypesFilterSql(types: readonly string[]): Prisma.Sql {
  if (types.length === 0) return Prisma.empty;
  const uv = types.includes("uv_print");
  const uvDtf = types.includes("uv_dtf");
  const plain = types.filter((t) => t !== "uv_print" && t !== "uv_dtf");
  if (uv && uvDtf) plain.push("uv_print");
  const parts: Prisma.Sql[] = [];
  if (plain.length > 0) parts.push(Prisma.sql`ol.product_type = ANY(${plain})`);
  if (uv !== uvDtf) {
    parts.push(
      uvDtf
        ? Prisma.sql`(ol.product_type = 'uv_print' AND ${UV_DTF_LINE_SQL})`
        : Prisma.sql`(ol.product_type = 'uv_print' AND NOT ${UV_DTF_LINE_SQL})`,
    );
  }
  if (uvDtf) parts.push(uvDtfNotebookLineSql("ol"));
  return Prisma.sql`AND EXISTS (SELECT 1 FROM order_lines ol WHERE ol.order_id = orders.id AND (${Prisma.join(parts, " OR ")}))`;
}

/**
 * «Лаборатория» on `orders`: the same states as the list shows (`photoLab/linePlace.ts`).
 * The first condition is written like the partial index `order_lines_lab_open_idx`, so
 * only the few orders with open lab lines are read.
 */
export function orderLabFilterSql(lab: OrderLabFilter): Prisma.Sql {
  const line =
    lab === "not_handed"
      ? Prisma.sql`AND ol.lab_status IS NULL`
      : lab === "queued"
        ? Prisma.sql`AND ol.lab_status = 'QUEUED'`
        : lab === "at_lab"
          ? Prisma.sql`AND ol.lab_status = 'SENT'`
          : Prisma.empty;
  const open = Prisma.sql`AND orders.id IN (SELECT ol.order_id FROM order_lines ol WHERE ol.work_place = 'lab' AND ol.production_status <> 'DONE' ${line})`;
  if (lab !== "waiting") return open;
  // `waitsForLab`: every other line done; an order of photos alone waits once all of them have left.
  return Prisma.sql`${open} AND status NOT IN ('ISSUE', 'DELIVERED') AND NOT EXISTS (
    SELECT 1 FROM order_lines ow WHERE ow.order_id = orders.id AND ow.production_status <> 'DONE' AND COALESCE(ow.work_place, 'workshop') <> 'lab')
    AND (EXISTS (SELECT 1 FROM order_lines oo WHERE oo.order_id = orders.id AND COALESCE(oo.work_place, 'workshop') <> 'lab')
      OR NOT EXISTS (SELECT 1 FROM order_lines oq WHERE oq.order_id = orders.id AND oq.lab_status IS DISTINCT FROM 'SENT' AND oq.production_status <> 'DONE'))`;
}

/**
 * `AND …` on `orders` (unaliased) for «Ещё фильтры». Empty when nothing is
 * picked, so the default list SQL stays exactly as before.
 *
 * - urgent: `is_prio` — the 🔥 the list shows. A dealer's «Срочно» always sets
 *   `is_prio` too (`dealerUrgencyOnColumns`), staff «off» clears both, and «Выдан»
 *   clears `is_prio` while keeping the fee marker, so `is_prio` is exactly
 *   «staff 🔥 OR active dealer urgency».
 * - paid: `is_paid` — the same flag as the green / red money badge in the list.
 * - delivery: storefront `delivery_method`; studio orders have none (NULL) and
 *   are picked up at the studio, so NULL counts as «Самовывоз».
 * - sentBy: `sent_to_workshop_by` («Передал в цех»).
 */
export function orderExtraFilterSql(userId: string, f: OrderExtraFilters): Prisma.Sql {
  const parts: Prisma.Sql[] = [];
  if (f.types.length > 0) parts.push(orderTypesFilterSql(f.types));
  if (f.urgent) parts.push(Prisma.sql`AND is_prio = true`);
  if (f.paid === "paid") parts.push(Prisma.sql`AND is_paid = true`);
  else if (f.paid === "unpaid") parts.push(Prisma.sql`AND is_paid = false`);
  if (f.delivery === "pickup") {
    parts.push(Prisma.sql`AND (delivery_method IS NULL OR delivery_method NOT IN ('courier_chisinau', 'courier_moldova'))`);
  } else if (f.delivery) {
    parts.push(Prisma.sql`AND delivery_method = ${f.delivery}`);
  }
  if (f.lab) parts.push(orderLabFilterSql(f.lab));
  if (f.sentBy) {
    parts.push(Prisma.sql`AND sent_to_workshop_by = ${f.sentBy === "mine" ? userId : f.sentBy}`);
  }
  if (parts.length === 0) return Prisma.empty;
  // Leading space: callers glue this right after another fragment (`…${needsProcurementFilter}${extraFilter}`),
  // and without it «Нужна закупка» gave `= trueAND …`, a syntax error.
  return Prisma.join(parts, " ", " ");
}

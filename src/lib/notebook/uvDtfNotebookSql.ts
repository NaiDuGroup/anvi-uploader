import { Prisma } from "@prisma/client";

/**
 * SQL twin of `isUvDtfNotebookSnapshot`: an `order_lines` row (alias given) is a
 * notebook printed as UV-DTF (spiral covers; `uvDtf: true` frozen on the line's
 * notebook snapshot). Such a line is a «Блокнот» by product and «UV-DTF» by
 * technique / workshop section. NULL-safe: false for lines without the key.
 */
export function uvDtfNotebookLineSql(alias: string): Prisma.Sql {
  if (!/^[a-z_][a-z0-9_]*$/i.test(alias)) throw new Error(`bad SQL alias: ${alias}`);
  const a = Prisma.raw(alias);
  return Prisma.sql`(${a}.product_type = 'notebook' AND COALESCE(${a}.notebook_product_snapshot->>'uvDtf', '') = 'true')`;
}

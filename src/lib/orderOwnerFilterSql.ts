import { Prisma } from "@prisma/client";
import { getDealerIds } from "./dealerIdsCache";
import {
  parseClientParam,
  parseCreatedByParam,
  type OrderClientFilter,
  type OrderCreatedByFilter,
} from "./orderOwnerFilterParams";

/** Matches nothing — a dealer filter with no dealers returns an empty list cleanly. */
const NO_ROWS = Prisma.sql`AND FALSE`;

/** `AND …` on `orders` for «Кто создал». `dealerUserIds` is only read for `dealers`. */
export function createdByFilterSql(
  filter: OrderCreatedByFilter | null,
  ctx: { userId: string; dealerUserIds?: readonly string[] },
): Prisma.Sql {
  if (!filter) return Prisma.empty;
  switch (filter.kind) {
    case "mine":
      return Prisma.sql`AND created_by = ${ctx.userId}`;
    case "user":
      return Prisma.sql`AND created_by = ${filter.userId}`;
    case "dealers": {
      const ids = ctx.dealerUserIds ?? [];
      return ids.length > 0 ? Prisma.sql`AND created_by = ANY(${[...ids]})` : NO_ROWS;
    }
    case "shop":
      return Prisma.sql`AND source = 'shop'`;
    case "guests":
      return Prisma.sql`AND created_by IS NULL AND source <> 'shop'`;
  }
}

/** `AND …` on `orders` for «Клиент / дилер». `dealerClientIds` is only read for `dealers`. */
export function clientFilterSql(
  filter: OrderClientFilter | null,
  ctx: { dealerClientIds?: readonly string[] } = {},
): Prisma.Sql {
  if (!filter) return Prisma.empty;
  if (filter.kind === "client") return Prisma.sql`AND client_id = ${filter.clientId}`;
  const ids = ctx.dealerClientIds ?? [];
  return ids.length > 0 ? Prisma.sql`AND client_id = ANY(${[...ids]})` : NO_ROWS;
}

export interface OrderOwnerFilterInput {
  /** Raw `createdBy` param. */
  createdBy?: string | null;
  /** Raw `client` param. */
  client?: string | null;
  /** Legacy `onlyMine=true` → «Мои» when `createdBy` is empty. */
  onlyMine?: boolean;
}

/**
 * Both filters as one SQL fragment. Touches the dealer-ids cache only when a
 * «дилеры» option is picked, so the default list path does no extra work.
 */
export async function orderOwnerFilterSql(
  userId: string,
  input: OrderOwnerFilterInput,
): Promise<Prisma.Sql> {
  const createdBy = parseCreatedByParam(input.createdBy, input.onlyMine ?? false);
  const client = parseClientParam(input.client);
  if (!createdBy && !client) return Prisma.empty;
  const needDealers = createdBy?.kind === "dealers" || client?.kind === "dealers";
  const dealers = needDealers ? await getDealerIds() : null;
  return Prisma.sql`${createdByFilterSql(createdBy, {
    userId,
    dealerUserIds: dealers?.userIds,
  })} ${clientFilterSql(client, { dealerClientIds: dealers?.clientIds })}`;
}

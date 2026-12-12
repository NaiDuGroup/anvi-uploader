import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/roles";
import { createClientBodySchema } from "@/lib/validations";
import { normalizedPhoneForDb } from "@/lib/studioClient";
import { duplicateClientResponseBody, findDuplicateClient } from "@/lib/clientDuplicatesServer";
import { phoneSearchDigitVariants } from "@/lib/phoneNormalize";
import { serializeOrderPrice } from "@/lib/orderPriceDecimal";
import {
  EMPTY_CLIENT_ACTIVITY,
  EMPTY_CLIENT_DEBT,
  mergeClientOrderActivity,
  mergeClientOrderAggregates,
} from "@/lib/clientDebt";
import { escapeLikePattern, parseClientsListParams } from "@/lib/clientsListParams";
import { clientIdsByExtraContactsDigitsSql, clientsOrderedPageSql, orderRowsByIds } from "@/lib/clientsListSql";
import { round2 } from "@/lib/money";
import { UNPAID_SHOP_ORDER_WHERE } from "@/lib/shop/orderFlags";
import { parseListPage } from "@/lib/listPagination";

/** List and create: studio admin, workshop, superadmin (same as orders). */
function requireAdmin(user: Awaited<ReturnType<typeof getSessionUser>>) {
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdmin(user.role)) {
    return NextResponse.json(
      { error: "Forbidden: only studio admin can manage clients" },
      { status: 403 },
    );
  }
  return null;
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();
    const denied = requireAdmin(user);
    if (denied) return denied;

    const { searchParams } = new URL(request.url);
    const { page, take, skip } = parseListPage(searchParams, { defaultLimit: 50, maxLimit: 100 });
    const params = parseClientsListParams(searchParams);
    const { search } = params;

    // Base filters (search, kind, cabinet): the summary tiles count over these.
    const base: Prisma.StudioCustomerWhereInput[] = [];
    if (search.length > 0) {
      // «%» / «_» are literal characters for the user, not LIKE wildcards.
      const like = escapeLikePattern(search);
      const digitVariants = phoneSearchDigitVariants(search);
      // «Доп. контакты» phones: separators ignored in SQL (Prisma has no regexp_replace).
      const extraContactIds = digitVariants.length
        ? (
            await prisma.$queryRaw<{ id: string }[]>(clientIdsByExtraContactsDigitsSql(digitVariants))
          ).map((r) => r.id)
        : [];
      base.push({
        OR: [
          { personName: { contains: like, mode: "insensitive" } },
          { companyName: { contains: like, mode: "insensitive" } },
          { phone: { contains: like, mode: "insensitive" } },
          { companyIdno: { contains: like, mode: "insensitive" } },
          { email: { contains: like, mode: "insensitive" } },
          { extraContacts: { contains: like, mode: "insensitive" } },
          // Phones are stored as typed («+37369…» / «069…»): match the digits with or without the 373 / 0 prefix.
          ...digitVariants.map((d) => ({ phoneNormalized: { contains: d } })),
          ...(extraContactIds.length ? [{ id: { in: extraContactIds } }] : []),
        ],
      });
    }
    // Case-insensitive: a few old rows carry `individual` in lower case.
    if (params.kind) base.push({ kind: { equals: params.kind, mode: "insensitive" } });
    if (params.portal) base.push({ userAccount: { isNot: null } });
    const baseWhere: Prisma.StudioCustomerWhereInput = base.length ? { AND: base } : {};

    // «Только должники»: same rule as `unpaidCount` below (unpaid, not an unpaid storefront order).
    const debtorWhere: Prisma.StudioCustomerWhereInput = {
      orders: { some: { deletedAt: null, isPaid: false, NOT: UNPAID_SHOP_ORDER_WHERE } },
    };
    const and = [...base];
    if (params.debtors) and.push(debtorWhere);
    // «Только дилеры»: clients with the dealer switch on.
    if (params.dealers) and.push({ isDealer: true });
    const where: Prisma.StudioCustomerWhereInput = and.length ? { AND: and } : {};

    const select = {
      id: true,
      kind: true,
      phone: true,
      personName: true,
      companyName: true,
      companyIdno: true,
      email: true,
      isDealer: true,
      extraContacts: true,
      createdAt: true,
      updatedAt: true,
      userAccount: { select: { id: true, name: true } },
    } satisfies Prisma.StudioCustomerSelect;

    const summaryPromise = Promise.all([
      prisma.studioCustomer.count({ where: baseWhere }),
      prisma.studioCustomer.count({ where: { AND: [...base, { isDealer: true }] } }),
      prisma.studioCustomer.count({ where: { AND: [...base, debtorWhere] } }),
      prisma.order.aggregate({
        where: {
          deletedAt: null,
          isPaid: false,
          NOT: UNPAID_SHOP_ORDER_WHERE,
          ...(base.length ? { studioClient: { is: baseWhere } } : { clientId: { not: null } }),
        },
        _sum: { price: true },
      }),
    ]);
    // Awaited after the list; a failure there must not surface as an unhandled rejection.
    summaryPromise.catch(() => {});

    let clients: Prisma.StudioCustomerGetPayload<{ select: typeof select }>[];
    let total: number;
    if (params.sort === "updated") {
      [clients, total] = await Promise.all([
        prisma.studioCustomer.findMany({
          where,
          orderBy: params.dir === "asc" ? [{ updatedAt: "asc" }, { id: "asc" }] : [{ updatedAt: "desc" }, { id: "asc" }],
          skip,
          take,
          select,
        }),
        prisma.studioCustomer.count({ where }),
      ]);
    } else {
      // Sort by an order aggregate / the display name: filter with Prisma, order the id set in SQL.
      const idRows = await prisma.studioCustomer.findMany({ where, select: { id: true } });
      const ids = idRows.map((r) => r.id);
      total = ids.length;
      const pageIds =
        ids.length === 0
          ? []
          : (
              await prisma.$queryRaw<{ id: string }[]>(
                clientsOrderedPageSql({ ids, sort: params.sort, dir: params.dir, take, skip }),
              )
            ).map((r) => r.id);
      const rows = pageIds.length
        ? await prisma.studioCustomer.findMany({ where: { id: { in: pageIds } }, select })
        : [];
      clients = orderRowsByIds(pageIds, rows);
    }

    const clientIds = clients.map((c) => c.id);
    const [totalsRows, unpaidRows, turnoverRows] = await Promise.all([
      prisma.order.groupBy({
        by: ["clientId"],
        where: { clientId: { in: clientIds }, deletedAt: null },
        _count: { _all: true },
        _max: { createdAt: true },
      }),
      prisma.order.groupBy({
        by: ["clientId"],
        where: {
          clientId: { in: clientIds },
          deletedAt: null,
          isPaid: false,
          // Unpaid storefront orders are prepaid online, not the client's debt.
          NOT: UNPAID_SHOP_ORDER_WHERE,
        },
        _count: { _all: true },
        _sum: { price: true },
      }),
      prisma.order.groupBy({
        by: ["clientId"],
        // Turnover: what the client has ordered; storefront orders whose online payment never went through do not count.
        where: { clientId: { in: clientIds }, deletedAt: null, NOT: UNPAID_SHOP_ORDER_WHERE },
        _sum: { price: true },
      }),
    ]);

    const debtByClient = mergeClientOrderAggregates(
      totalsRows.map((r) => ({ clientId: r.clientId, count: r._count._all })),
      unpaidRows.map((r) => ({
        clientId: r.clientId,
        count: r._count._all,
        sumMdl: serializeOrderPrice(r._sum.price),
      })),
    );
    const activityByClient = mergeClientOrderActivity(
      totalsRows.map((r) => ({ clientId: r.clientId, lastOrderAt: r._max.createdAt })),
      turnoverRows.map((r) => ({ clientId: r.clientId, sumMdl: serializeOrderPrice(r._sum.price) })),
    );

    const [summaryTotal, summaryDealers, summaryDebtors, debtAgg] = await summaryPromise;

    return NextResponse.json({
      clients: clients.map((c) => ({
        ...c,
        ...(debtByClient.get(c.id) ?? EMPTY_CLIENT_DEBT),
        ...(activityByClient.get(c.id) ?? EMPTY_CLIENT_ACTIVITY),
      })),
      total,
      page,
      pageSize: take,
      summary: {
        total: summaryTotal,
        dealers: summaryDealers,
        debtors: summaryDebtors,
        debtTotalMdl: round2(serializeOrderPrice(debtAgg._sum.price) ?? 0),
      },
    });
  } catch (error) {
    console.error("GET /api/admin/clients:", error);
    const dev = process.env.NODE_ENV === "development";
    const message =
      error instanceof Error ? error.message : "Failed to load clients";
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      return NextResponse.json(
        {
          error: dev ? message : "Database error",
          code: error.code,
          ...(dev ? { meta: error.meta } : {}),
        },
        { status: 500 },
      );
    }
    return NextResponse.json(
      { error: dev ? message : "Failed to load clients" },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  const denied = requireAdmin(user);
  if (denied) return denied;

  try {
    const body = await request.json();
    const validated = createClientBodySchema.parse(body);

    const phoneNorm =
      validated.kind === "INDIVIDUAL"
        ? normalizedPhoneForDb(validated.phone!)
        : normalizedPhoneForDb(validated.phone?.trim() ?? "") ?? null;

    const dup = await findDuplicateClient({
      kind: validated.kind,
      phoneNormalized: phoneNorm,
      companyIdno: validated.kind === "LEGAL" ? validated.companyIdno : null,
    });
    if (dup) {
      return NextResponse.json(duplicateClientResponseBody(dup), { status: 409 });
    }

    const client = await prisma.studioCustomer.create({
      data: {
        kind: validated.kind,
        extraContacts: validated.extraContacts?.trim() || null,
        phone: validated.phone?.trim() || null,
        phoneNormalized: phoneNorm,
        personName: validated.personName?.trim() || null,
        companyName: validated.companyName?.trim() || null,
        companyIdno: validated.companyIdno?.trim() || null,
      },
    });

    return NextResponse.json(client, { status: 201 });
  } catch (error) {
    console.error("Failed to create client:", error);
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Validation failed", details: error.flatten() },
        { status: 400 },
      );
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 400 },
      );
    }
    if (error instanceof Prisma.PrismaClientValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    const message =
      error instanceof Error ? error.message : "Failed to create client";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

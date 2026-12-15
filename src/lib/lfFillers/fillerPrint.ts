import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import {
  isLfFillerKind,
  lfFillerKindOfMaterial,
  type LfFillerErrorCode,
  type LfFillerKind,
  type LfFillerPrintRequest,
  type LfFillerPrintResult,
} from "./fillerTypes";

/**
 * «Напечатано» for fillers: the pieces go on the shelf and into the log, once
 * per print id. Roll stock, orders and prices are not touched: the order lines
 * already write off their metres, a filler only uses what was thrown away.
 */

export interface PrintDesignRow {
  id: string;
  title: string;
  materialKind: string;
  widthCm: number;
  heightCm: number;
}

export interface PrintItem {
  designId: string;
  title: string;
  widthCm: number;
  heightCm: number;
  pieces: number;
  areaM2: number;
}

export type PrintFailure = { ok: false; error: LfFillerErrorCode; status: number; title?: string; countedAt?: string; countedBy?: string | null };

const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/**
 * The counted pieces per design. The limit and the archive do not refuse here:
 * the pieces are printed already and lie on the table, so they are counted.
 */
export function resolvePrintItems(
  kind: LfFillerKind,
  items: LfFillerPrintRequest["items"],
  designs: readonly PrintDesignRow[],
): { ok: true; items: PrintItem[] } | PrintFailure {
  const byId = new Map(designs.map((d) => [d.id, d]));
  const pieces = new Map<string, number>();
  for (const i of items) {
    if (!Number.isInteger(i.pieces) || i.pieces < 1) return { ok: false, error: "invalid", status: 400 };
    pieces.set(i.designId, (pieces.get(i.designId) ?? 0) + i.pieces);
  }
  if (pieces.size === 0) return { ok: false, error: "invalid", status: 400 };
  const out: PrintItem[] = [];
  for (const [designId, n] of [...pieces].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const d = byId.get(designId);
    if (!d) return { ok: false, error: "design_not_found", status: 404 };
    if (!isLfFillerKind(d.materialKind) || d.materialKind !== kind) {
      return { ok: false, error: "design_wrong_material", status: 409, title: d.title };
    }
    out.push({
      designId,
      title: d.title,
      widthCm: d.widthCm,
      heightCm: d.heightCm,
      pieces: n,
      areaM2: round4((d.widthCm * d.heightCm * n) / 10_000),
    });
  }
  return { ok: true, items: out };
}

/** The client side of a layout (ticked lines and their tiles), whatever their order. */
export function fillerLayoutKey(orderLineIds: readonly string[], tileIds: readonly string[]): string {
  const norm = (ids: readonly string[]) => [...new Set(ids)].sort();
  return createHash("sha256").update(JSON.stringify([norm(orderLineIds), norm(tileIds)])).digest("hex");
}

function isDuplicateId(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

async function countedPrint(
  prisma: PrismaClient,
  printId: string,
  wanted: readonly PrintItem[] | null,
): Promise<{ ok: true; result: LfFillerPrintResult } | PrintFailure | null> {
  const print = await prisma.lfFillerPrint.findUnique({
    where: { id: printId },
    include: { items: { orderBy: { designId: "asc" }, include: { design: { select: { onShelf: true, stockLimit: true } } } } },
  });
  if (!print) return null;
  const same =
    !wanted ||
    (wanted.length === print.items.length &&
      wanted.every((w, i) => w.designId === print.items[i]!.designId && w.pieces === print.items[i]!.pieces));
  if (!same) return { ok: false, error: "print_id_conflict", status: 409 };
  return {
    ok: true,
    result: {
      printId,
      alreadyCounted: true,
      pieces: print.pieces,
      areaM2: print.areaM2,
      createdAt: print.createdAt.toISOString(),
      items: print.items.map((i) => ({
        designId: i.designId,
        title: i.title,
        pieces: i.pieces,
        onShelf: i.design.onShelf,
        stockLimit: i.design.stockLimit,
      })),
    },
  };
}

export async function confirmFillerPrint(
  prisma: PrismaClient,
  req: LfFillerPrintRequest,
  user: { id: string; name: string },
): Promise<{ ok: true; result: LfFillerPrintResult } | PrintFailure> {
  const kind = lfFillerKindOfMaterial(req.materialLabel);
  if (!kind) return { ok: false, error: "material_not_supported", status: 409 };
  const designs = await prisma.lfFillerDesign.findMany({
    where: { id: { in: [...new Set(req.items.map((i) => i.designId))] } },
    select: { id: true, title: true, materialKind: true, widthCm: true, heightCm: true },
  });
  const resolved = resolvePrintItems(kind, req.items, designs);
  if (!resolved.ok) return resolved;

  // The same print sent again (double click, lost answer): answer, count nothing.
  const before = await countedPrint(prisma, req.printId, resolved.items);
  if (before) return before;

  const layoutKey = fillerLayoutKey(req.orderLineIds, req.tileIds);
  if (!req.confirmRepeat) {
    const last = await prisma.lfFillerPrint.findFirst({ where: { layoutKey }, orderBy: { createdAt: "desc" } });
    // This very print, saved by a click sent at the same moment since the look above: it is that answer, not a repeat.
    if (last?.id === req.printId) {
      const same = await countedPrint(prisma, req.printId, resolved.items);
      if (same) return same;
    }
    if (last) {
      return {
        ok: false,
        error: "repeat_layout",
        status: 409,
        countedAt: last.createdAt.toISOString(),
        countedBy: last.createdByName,
      };
    }
  }

  try {
    const result = await prisma.$transaction(async (tx): Promise<LfFillerPrintResult> => {
      // The unique id goes first: of two simultaneous calls one stops right here.
      const print = await tx.lfFillerPrint.create({
        data: {
          id: req.printId,
          materialKind: kind,
          materialLabel: req.materialLabel,
          layoutKey,
          pieces: resolved.items.reduce((n, i) => n + i.pieces, 0),
          areaM2: round4(resolved.items.reduce((n, i) => n + i.areaM2, 0)),
          createdById: user.id,
          createdByName: user.name,
          items: { create: resolved.items },
        },
      });
      const items: LfFillerPrintResult["items"] = [];
      for (const i of resolved.items) {
        const d = await tx.lfFillerDesign.update({
          where: { id: i.designId },
          data: { onShelf: { increment: i.pieces }, printedTotal: { increment: i.pieces } },
          select: { onShelf: true, stockLimit: true },
        });
        items.push({ designId: i.designId, title: i.title, pieces: i.pieces, ...d });
      }
      return {
        printId: print.id,
        alreadyCounted: false,
        pieces: print.pieces,
        areaM2: print.areaM2,
        createdAt: print.createdAt.toISOString(),
        items,
      };
    });
    return { ok: true, result };
  } catch (error) {
    if (!isDuplicateId(error)) throw error;
    const counted = await countedPrint(prisma, req.printId, resolved.items);
    if (counted) return counted;
    throw error;
  }
}

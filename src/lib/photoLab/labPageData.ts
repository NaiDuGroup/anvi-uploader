import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dayKeyOf } from "@/lib/shop/report/period";
import { labCutoffState } from "./labDates";
import { labGroups, planLabLine, type LabBlock, type LabGroup } from "./labFiles";
import { isWorkshopLine } from "./linePlace";
import { expireStaleShipments, LAB_LINE_SELECT, labSettings, lineFingerprint, QUEUED_LINE_WHERE, readGroups, type LabLine } from "./shipments";

/** Everything the «Лаборатория» page shows. Plain JSON; no prices, names or phones. */

export interface LabQueueLine {
  id: string;
  orderId: string;
  orderNumber: number;
  /** «12545.2/4» → position and count of lines. */
  position: number;
  totalLines: number;
  isPrio: boolean;
  orderStatus: string;
  groups: LabGroup[];
  photos: number;
  /** Why it cannot go: known before sending (size, paper) or found when the last archive was built. */
  blocks: LabBlock[];
  fingerprint: string;
}

/** What changed after the photos left. */
export type LabWarning = "changed" | "deleted" | "order_trashed" | "issue" | "requeued";

export interface LabShipmentLine {
  itemId: string;
  lineId: string | null;
  orderId: string | null;
  orderNumber: number;
  status: "SENT" | "RECEIVED" | "PENDING" | "BLOCKED" | "RETURNED" | "REQUEUED";
  groups: LabGroup[];
  photos: number;
  warnings: LabWarning[];
}

export interface LabShipment {
  id: string;
  status: "BUILDING" | "SENT" | "FAILED";
  folderName: string;
  createdByName: string | null;
  createdAt: string;
  sentAt: string | null;
  readyAt: string | null;
  emailTo: string | null;
  /** Who got a blind copy. */
  emailCopies: string[];
  emailStatus: string | null;
  emailError: string | null;
  emailAt: string | null;
  failCode: string | null;
  archiveFiles: number | null;
  archiveBytes: number | null;
  /** Null when the link is not valid (any more). */
  downloadPath: string | null;
  linkExpiresAt: string | null;
  /** «Повторить» has lines to send. */
  canRetry: boolean;
  lines: LabShipmentLine[];
}

export interface LabHandLine extends Omit<LabQueueLine, "fingerprint" | "blocks"> {
  /** At the lab without a shipment (marked by hand) / not handed over yet. */
  state: "by_hand" | "not_handed" | "issue";
}

/** For the confirmation: which orders the received photos finish. */
export interface LabOrderOpenLines {
  orderId: string;
  orderNumber: number;
  /** Has nothing for the workshop: it becomes «Готов в студии» by itself. */
  photosOnly: boolean;
  /** Lines not finished anywhere. */
  openLineIds: string[];
  /** The customer gets the «ready for pickup» e-mail. */
  notifiesCustomer: boolean;
}

export interface LabPageData {
  queue: LabQueueLine[];
  other: LabHandLine[];
  shipments: LabShipment[];
  orders: LabOrderOpenLines[];
  settings: { email: string };
  /** 17:00–17:10 «now», later «passed», else null. */
  cutoff: "now" | "passed" | null;
  day: string;
}

const RECENT_SHIPMENTS = 30;

function savedBlocks(v: unknown): LabBlock[] {
  const blocks = (v as { blocks?: unknown } | null)?.blocks;
  return Array.isArray(blocks) ? (blocks as LabBlock[]) : [];
}

const photosIn = (groups: readonly LabGroup[]): number => groups.reduce((n, g) => n + g.photos, 0);

export async function fetchLabPage(now: Date = new Date()): Promise<LabPageData> {
  await expireStaleShipments(now);
  const [queued, others, shipments, settings] = await Promise.all([
    prisma.orderLine.findMany({ where: QUEUED_LINE_WHERE, select: LAB_LINE_SELECT, orderBy: [{ order: { orderNumber: "asc" } }, { sortOrder: "asc" }] }),
    prisma.orderLine.findMany({
      where: {
        workPlace: "lab",
        productionStatus: { not: "DONE" },
        labShipmentId: null,
        order: { deletedAt: null },
        OR: [{ labStatus: null }, { labStatus: "SENT" }, { labStatus: "QUEUED", order: { status: "ISSUE" } }],
      },
      select: LAB_LINE_SELECT,
      orderBy: [{ order: { orderNumber: "desc" } }, { sortOrder: "asc" }],
      take: 300,
    }),
    prisma.photoLabShipment.findMany({
      // The last ones, and any older one with photos still at the lab.
      where: {
        OR: [
          { lines: { some: { labStatus: "SENT" } } },
          { id: { in: (await prisma.photoLabShipment.findMany({ orderBy: { createdAt: "desc" }, take: RECENT_SHIPMENTS, select: { id: true } })).map((s) => s.id) } },
        ],
      },
      orderBy: { createdAt: "desc" },
      include: { items: { orderBy: { orderNumber: "asc" }, include: { orderLine: { select: LAB_LINE_SELECT } } } },
    }),
    labSettings(),
  ]);

  const orderIds = [...new Set([...queued, ...others, ...shipments.flatMap((s) => s.items.flatMap((i) => (i.orderLine ? [i.orderLine] : [])))].map((l) => l.orderId))];
  const [siblings, users] = await Promise.all([
    prisma.order.findMany({
      where: { id: { in: orderIds } },
      select: {
        id: true,
        orderNumber: true,
        source: true,
        customerEmail: true,
        deliveryMethod: true,
        orderLines: { orderBy: { sortOrder: "asc" }, select: { id: true, workPlace: true, productionStatus: true } },
      },
    }),
    prisma.user.findMany({ where: { id: { in: shipments.flatMap((s) => (s.createdById ? [s.createdById] : [])) } }, select: { id: true, name: true } }),
  ]);
  const byOrder = new Map(siblings.map((o) => [o.id, o]));
  const nameOf = new Map(users.map((u) => [u.id, u.name]));

  const base = (l: LabLine) => {
    const plan = planLabLine(l);
    const groups = labGroups(plan.files);
    const lines = byOrder.get(l.orderId)?.orderLines ?? [];
    return {
      plan,
      row: {
        id: l.id,
        orderId: l.orderId,
        orderNumber: l.order.orderNumber,
        position: lines.findIndex((x) => x.id === l.id) + 1,
        totalLines: lines.length,
        isPrio: l.order.isPrio,
        orderStatus: l.order.status,
        groups,
        photos: l.files.reduce((n, f) => n + Math.max(0, f.copies), 0),
      },
    };
  };

  const queue: LabQueueLine[] = queued.map((l) => {
    const { plan, row } = base(l);
    return { ...row, blocks: plan.blocks.length > 0 ? plan.blocks : savedBlocks(l.labError), fingerprint: lineFingerprint(l) };
  });
  const waiting = new Set(queue.filter((l) => l.blocks.length === 0).map((l) => l.id));

  return {
    queue,
    other: others.map((l) => ({
      ...base(l).row,
      state: l.labStatus === "SENT" ? ("by_hand" as const) : l.labStatus === "QUEUED" ? ("issue" as const) : ("not_handed" as const),
    })),
    shipments: shipments.map((s) => ({
      id: s.id,
      status: s.status as LabShipment["status"],
      folderName: s.folderName,
      createdByName: s.createdById ? (nameOf.get(s.createdById) ?? null) : null,
      createdAt: s.createdAt.toISOString(),
      sentAt: s.sentAt?.toISOString() ?? null,
      readyAt: s.readyAt?.toISOString() ?? null,
      emailTo: s.emailTo,
      emailCopies: s.emailCopies,
      emailStatus: s.emailStatus,
      emailError: s.emailError,
      emailAt: s.emailAt?.toISOString() ?? null,
      failCode: s.failCode,
      archiveFiles: s.archiveFiles,
      archiveBytes: s.archiveBytes == null ? null : Number(s.archiveBytes),
      downloadPath: s.archiveKey && s.emailAt && s.linkExpiresAt && s.linkExpiresAt > now ? `/api/photo-lab/${s.linkToken}` : null,
      linkExpiresAt: s.linkExpiresAt?.toISOString() ?? null,
      canRetry: s.status === "FAILED" && s.items.some((i) => i.status === "RETURNED" && i.orderLineId != null && waiting.has(i.orderLineId)),
      lines: s.items.map((i) => {
        const groups = readGroups(i.groups);
        return {
          itemId: i.id,
          lineId: i.orderLineId,
          orderId: i.orderLine?.orderId ?? null,
          orderNumber: i.orderNumber,
          status: i.status as LabShipmentLine["status"],
          groups,
          photos: photosIn(groups),
          warnings: warningsOf(i),
        };
      }),
    })),
    orders: siblings.map((o) => ({
      orderId: o.id,
      orderNumber: o.orderNumber,
      photosOnly: !o.orderLines.some(isWorkshopLine),
      openLineIds: o.orderLines.filter((l) => l.productionStatus !== "DONE").map((l) => l.id),
      notifiesCustomer: o.source === "shop" && !!o.customerEmail && o.deliveryMethod === "pickup",
    })),
    settings: { email: settings.email },
    cutoff: labCutoffState(now),
    day: dayKeyOf(now),
  };
}

function warningsOf(i: { status: string; fingerprint: string; orderLine: LabLine | null }): LabWarning[] {
  if (i.status === "REQUEUED") return ["requeued"];
  if (i.status !== "SENT") return [];
  const l = i.orderLine;
  if (!l) return ["deleted"];
  const out: LabWarning[] = [];
  if (l.order.deletedAt) out.push("order_trashed");
  if (l.order.status === "ISSUE") out.push("issue");
  if (lineFingerprint(l) !== i.fingerprint) out.push("changed");
  return out;
}

/** Orders whose photos wait for a shipment, and their photos: the menu badge and the 17:00 reminder. */
export async function labQueueCounts(db: Prisma.TransactionClient | typeof prisma = prisma): Promise<{ orders: number; photos: number }> {
  const lines = await db.orderLine.findMany({ where: QUEUED_LINE_WHERE, select: { orderId: true, files: { select: { copies: true } } } });
  return {
    orders: new Set(lines.map((l) => l.orderId)).size,
    photos: lines.reduce((n, l) => n + l.files.reduce((k, f) => k + Math.max(0, f.copies), 0), 0),
  };
}

import { createHash, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { notifyShopOrder } from "@/lib/email/shopNotify";
import { emailProviderConfigured, sendEmail, type SendResult } from "@/lib/email/send";
import { readLocalFile, saveLocalStream } from "@/lib/local-storage";
import type { OrderLogEntry } from "@/lib/orderLog";
import { HEAVY_TX_OPTIONS, prisma } from "@/lib/prisma";
import { getObjectBytesIfSmall, isLocalObjectStorage, putObjectStream } from "@/lib/r2";
import { dayKeyOf } from "@/lib/shop/report/period";
import { ArchiveTimeError, ArchiveTooBigError, buildLabArchive, type ArchiveLine } from "./labArchive";
import { expectedReadyAt, shipmentFolderName } from "./labDates";
import { labFingerprintSource, labGroups, mergeLabGroups, planLabLine, type LabBlock, type LabGroup, type LabLineRow } from "./labFiles";
import { labEmail } from "./labEmail";
import { productionStatusOfLab } from "./linePlace";
import { labLog, settleOrderPlacesInTx } from "./orderPlaces";

/**
 * Shipments to the photo lab: what an admin sent in one press.
 *
 * Press → the lines are claimed (`labShipmentId`) under row locks, so no line
 * can be in two shipments; the archive is built after the response; the e-mail
 * with the link goes out; only then the lines become SENT. Whatever fails
 * before that puts them back in the queue. `requestKey` is made when the admin
 * opens the page: the same press repeated finds its own shipment.
 */

type Tx = Prisma.TransactionClient;

/** Under the function's 300 s: an archive that is not ready by then is given up with a clear reason. */
const BUILD_BUDGET_MS = 240_000;
/** A build this old died with its function (the limit above + the e-mail + the last write). */
const STALE_AFTER_MS = 6 * 60_000;
export const LINK_DAYS = 14;
/** Storage deletes `layouts/` after 30 days; no link promises more than the file has left. */
const ARCHIVE_DAYS = 29;
const MAX_PHOTO_BYTES = 200 * 1024 * 1024;
const DAY_MS = 86_400_000;

export type LabErrorCode =
  | "no_email_settings"
  | "nothing_to_send"
  /** The queue is not what the admin saw: reload and look again. */
  | "changed"
  | "lines_blocked"
  | "shipment_not_found"
  | "wrong_state"
  | "archive_gone"
  | "line_not_found"
  | "email_failed"
  | "bad_date";

export class LabError extends Error {
  constructor(
    readonly code: LabErrorCode,
    readonly httpStatus: number = 409,
    readonly detail?: string,
  ) {
    super(code);
    this.name = "LabError";
  }
}

export const LAB_LINE_SELECT = {
  id: true,
  orderId: true,
  sortOrder: true,
  productType: true,
  shopLineData: true,
  labFinish: true,
  labStatus: true,
  labStatusAt: true,
  labShipmentId: true,
  labError: true,
  workPlace: true,
  productionStatus: true,
  files: { orderBy: { id: "asc" }, select: { id: true, fileUrl: true, fileName: true, copies: true, paperType: true } },
  order: { select: { id: true, orderNumber: true, status: true, deletedAt: true, isPrio: true } },
} as const satisfies Prisma.OrderLineSelect;

export type LabLine = Prisma.OrderLineGetPayload<{ select: typeof LAB_LINE_SELECT }>;

/** Lines waiting for a shipment. An order with a problem waits until it is solved. */
export const QUEUED_LINE_WHERE = {
  workPlace: "lab",
  labStatus: "QUEUED",
  labShipmentId: null,
  order: { deletedAt: null, status: { not: "ISSUE" } },
} as const satisfies Prisma.OrderLineWhereInput;

export function lineFingerprint(line: LabLineRow): string {
  return createHash("sha256").update(labFingerprintSource(line)).digest("base64url");
}

/** Lock orders, then their lines, in a fixed order: like every other writer, so nobody deadlocks. */
async function lockLines(tx: Tx, lineIds: readonly string[]): Promise<LabLine[]> {
  const owners = await tx.orderLine.findMany({ where: { id: { in: [...lineIds] } }, select: { orderId: true } });
  const orderIds = [...new Set(owners.map((l) => l.orderId))].sort();
  if (orderIds.length === 0) return [];
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ANY(${orderIds}) ORDER BY id FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM order_lines WHERE id = ANY(${[...lineIds].sort()}) ORDER BY id FOR UPDATE`;
  const lines = await tx.orderLine.findMany({ where: { id: { in: [...lineIds] } }, select: LAB_LINE_SELECT });
  return lines.sort((a, b) => a.order.orderNumber - b.order.orderNumber || a.sortOrder - b.sortOrder);
}

const isWaiting = (l: LabLine): boolean =>
  l.workPlace === "lab" && l.labStatus === "QUEUED" && l.labShipmentId == null && !l.order.deletedAt && l.order.status !== "ISSUE";

/** One history entry per line whose lab state changed. */
async function logLines(
  tx: Tx,
  lines: readonly { line: LabLine; from: string | null; to: string }[],
  userId: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  if (lines.length === 0) return;
  const orderIds = [...new Set(lines.map((l) => l.line.orderId))];
  const siblings = await tx.orderLine.findMany({ where: { orderId: { in: orderIds } }, orderBy: { sortOrder: "asc" }, select: { id: true, orderId: true } });
  const rows: OrderLogEntry[] = lines.map(({ line, from, to }) =>
    labLog(
      { id: line.orderId, orderNumber: line.order.orderNumber, orderLines: siblings.filter((s) => s.orderId === line.orderId) },
      line.id,
      userId,
      "line_lab_status",
      from,
      to,
      metadata,
    ),
  );
  await tx.orderLog.createMany({ data: rows });
}

export async function labSettings(db: Tx | typeof prisma = prisma): Promise<{ email: string; emailCopies: string[]; subject: string; message: string }> {
  const s = await db.photoLabSettings.findUnique({ where: { id: "default" } });
  return { email: s?.email?.trim() ?? "", emailCopies: s?.emailCopies ?? [], subject: s?.subject?.trim() ?? "", message: s?.message?.trim() ?? "" };
}

export interface CreateShipmentResult {
  id: string;
  /** False = the same press again: this shipment already exists. */
  created: boolean;
}

/** Claim the reviewed lines for a new shipment. The caller runs {@link runShipment} when `created`. */
export async function createShipment(params: {
  requestKey: string;
  /** Lines with the state the admin saw. */
  lines: readonly { id: string; fingerprint: string }[];
  userId: string;
  now?: Date;
}): Promise<CreateShipmentResult> {
  const now = params.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    // One shipment is opened at a time: the same key, or the same lines, twice at once.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('photo_lab_shipment'))`;
    const existing = await tx.photoLabShipment.findUnique({ where: { requestKey: params.requestKey }, select: { id: true } });
    if (existing) return { id: existing.id, created: false };
    if (!(await labSettings(tx)).email) throw new LabError("no_email_settings");
    if (params.lines.length === 0) throw new LabError("nothing_to_send");
    const seen = new Map(params.lines.map((l) => [l.id, l.fingerprint]));
    const lines = await lockLines(tx, [...seen.keys()]);
    if (lines.length !== seen.size || lines.some((l) => !isWaiting(l) || lineFingerprint(l) !== seen.get(l.id))) throw new LabError("changed");
    const plans = lines.map((l) => ({ line: l, plan: planLabLine(l) }));
    if (plans.some((p) => p.plan.blocks.length > 0)) throw new LabError("lines_blocked");

    const day = dayKeyOf(now);
    const earlier = await tx.photoLabShipment.count({ where: { day } });
    const shipment = await tx.photoLabShipment.create({
      data: {
        requestKey: params.requestKey,
        status: "BUILDING",
        day,
        folderName: shipmentFolderName(day, earlier),
        createdById: params.userId,
        createdAt: now,
        attemptAt: now,
        linkToken: randomBytes(32).toString("base64url"),
        items: {
          create: plans.map(({ line, plan }) => ({
            orderLineId: line.id,
            orderNumber: line.order.orderNumber,
            fingerprint: lineFingerprint(line),
            groups: labGroups(plan.files) as unknown as Prisma.InputJsonValue,
          })),
        },
      },
      select: { id: true },
    });
    await claimLines(tx, lines, shipment.id, now);
    return { id: shipment.id, created: true };
  }, HEAVY_TX_OPTIONS);
}

async function claimLines(tx: Tx, lines: readonly LabLine[], shipmentId: string, at: Date): Promise<void> {
  await tx.orderLine.updateMany({
    where: { id: { in: lines.map((l) => l.id) } },
    data: { labShipmentId: shipmentId, labError: Prisma.DbNull, productionStatus: productionStatusOfLab("QUEUED", true), productionStatusAt: at },
  });
}

/** Lines of a shipment that did not leave: back to the queue. */
async function releaseLines(tx: Tx, shipmentId: string, at: Date, onlyIds?: readonly string[]): Promise<void> {
  await tx.orderLine.updateMany({
    where: { labShipmentId: shipmentId, labStatus: "QUEUED", ...(onlyIds ? { id: { in: [...onlyIds] } } : {}) },
    data: { labShipmentId: null, productionStatus: productionStatusOfLab("QUEUED"), productionStatusAt: at },
  });
}

async function readPhoto(key: string): Promise<Buffer | null> {
  if (isLocalObjectStorage()) return readLocalFile(key);
  const got = await getObjectBytesIfSmall(key, MAX_PHOTO_BYTES);
  if (!got) return null;
  // Too large for one photo: the admin sees the file named, like any other it cannot convert.
  return "bytes" in got ? got.bytes : Buffer.alloc(0);
}

export interface ShipmentDeps {
  read?: typeof readPhoto;
  store?: (key: string, bytes: AsyncIterable<Uint8Array>) => Promise<number>;
  send?: typeof sendEmail;
  now?: () => Date;
  budgetMs?: number;
}

const storeArchive = (key: string, bytes: AsyncIterable<Uint8Array>): Promise<number> =>
  isLocalObjectStorage() ? saveLocalStream(key, bytes) : putObjectStream(key, bytes, "application/zip");

/** Build the archive of a claimed shipment, send the e-mail, mark the lines. Never throws. */
export async function runShipment(shipmentId: string, deps: ShipmentDeps = {}): Promise<void> {
  const clock = deps.now ?? (() => new Date());
  const shipment = await prisma.photoLabShipment.findUnique({ where: { id: shipmentId } });
  if (!shipment || shipment.status !== "BUILDING") return;
  const attempt = shipment.attempts;
  /** The provider took the e-mail: whatever fails after that, the lab may have it. */
  let mailed = false;
  const fail = (code: string, email?: SendResult): Promise<void> => failShipment(shipmentId, attempt, code, clock(), email);
  try {
    const deadline = Date.now() + (deps.budgetMs ?? BUILD_BUDGET_MS);
    const claimed = await prisma.orderLine.findMany({ where: { labShipmentId: shipmentId, labStatus: "QUEUED" }, select: LAB_LINE_SELECT });
    // An order put aside or thrown away in between does not leave.
    let lines = claimed
      .filter((l) => l.workPlace === "lab" && !l.order.deletedAt && l.order.status !== "ISSUE")
      .sort((a, b) => a.order.orderNumber - b.order.orderNumber || a.sortOrder - b.sortOrder);
    const dropped = claimed.filter((l) => !lines.includes(l)).map((l) => l.id);
    if (dropped.length > 0) await dropFromShipment(shipmentId, attempt, dropped, new Map(), clock());

    const hashOf = (): string => createHash("sha256").update(JSON.stringify([shipment.folderName, lines.map((l) => [l.order.orderNumber, lineFingerprint(l)])])).digest("base64url");
    let archive: { key: string; bytes: number; files: number; hash: string } | null =
      shipment.archiveKey && shipment.archiveHash === hashOf() && shipment.archiveFiles != null
        ? { key: shipment.archiveKey, bytes: Number(shipment.archiveBytes ?? 0), files: shipment.archiveFiles, hash: shipment.archiveHash }
        : null;
    while (!archive) {
      if (lines.length === 0) return await fail("no_lines");
      const key = `layouts/photo-lab/${shipmentId}/${randomBytes(16).toString("hex")}.zip`;
      const store = deps.store ?? storeArchive;
      const rows: ArchiveLine[] = lines.map((l) => ({ id: l.id, orderNumber: l.order.orderNumber, shopLineData: l.shopLineData, labFinish: l.labFinish, files: l.files }));
      const built = await buildLabArchive({ root: shipment.folderName, lines: rows, read: deps.read ?? readPhoto, store: (b) => store(key, b), deadline });
      if (built.ok) {
        archive = { key, bytes: built.bytes, files: built.files, hash: hashOf() };
      } else {
        // Bad files: their lines stay in the queue with the reason, the others go.
        await dropFromShipment(shipmentId, attempt, [...built.blocks.keys()], built.blocks, clock());
        lines = lines.filter((l) => !built.blocks.has(l.id));
      }
    }

    const settings = await labSettings();
    if (!settings.email) return await fail("no_email_settings");
    const sending = clock();
    // Written before the e-mail: if this function dies now, the retry knows it may have left.
    const mine = await prisma.photoLabShipment.updateMany({
      where: { id: shipmentId, status: "BUILDING", attempts: attempt },
      data: {
        archiveKey: archive.key,
        archiveBytes: BigInt(archive.bytes),
        archiveFiles: archive.files,
        archiveHash: archive.hash,
        linkExpiresAt: new Date(sending.getTime() + LINK_DAYS * DAY_MS),
        emailTo: settings.email,
        emailCopies: settings.emailCopies,
        emailStatus: "sending",
        emailError: null,
        emailAt: sending,
      },
    });
    if (mine.count === 0) return;
    const mail = labEmail({
      settings,
      folderName: shipment.folderName,
      groups: labGroups(lines.flatMap((l) => planLabLine(l).files)),
      token: shipment.linkToken,
      expiresAt: new Date(sending.getTime() + LINK_DAYS * DAY_MS),
      bytes: archive.bytes,
    });
    // The same e-mail repeated is sent once. Another address, copy or text is another key:
    // the provider refuses a known key with a different body.
    const key = createHash("sha256").update(JSON.stringify([archive.hash, mail])).digest("hex").slice(0, 32);
    const sent = await deliver(mail, `photo-lab-${shipmentId}-${key}`, deps.send);
    if (sent.status === "failed") return await fail("email_failed", sent);
    mailed = true;
    await finishShipment(shipmentId, attempt, lines, sent, clock());
  } catch (e) {
    console.error("[photo-lab] shipment failed:", shipmentId, e);
    const code = mailed ? "email_unknown" : e instanceof ArchiveTimeError ? "too_slow" : e instanceof ArchiveTooBigError ? "too_big" : "build_failed";
    await fail(code).catch((err: unknown) => console.error("[photo-lab] could not mark the failure:", err));
  }
}

async function deliver(mail: ReturnType<typeof labEmail>, idempotencyKey: string, send: typeof sendEmail = sendEmail): Promise<SendResult> {
  // Without a provider the e-mail is only logged: fine on a test server, a lost order on the real one.
  if (send === sendEmail && process.env.NODE_ENV === "production" && !emailProviderConfigured()) {
    return { provider: "console", status: "failed", error: "no e-mail provider" };
  }
  return send({ ...mail, template: "photo_lab", idempotencyKey });
}

async function dropFromShipment(shipmentId: string, attempt: number, lineIds: readonly string[], blocks: ReadonlyMap<string, LabBlock[]>, at: Date): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const lines = await lockLines(tx, lineIds);
    const mine = await tx.photoLabShipment.findFirst({ where: { id: shipmentId, status: "BUILDING", attempts: attempt }, select: { id: true } });
    if (!mine) return;
    await releaseLines(tx, shipmentId, at, lineIds);
    for (const l of lines) {
      const why = blocks.get(l.id);
      await tx.photoLabShipmentItem.updateMany({ where: { shipmentId, orderLineId: l.id }, data: { status: why ? "BLOCKED" : "RETURNED" } });
      if (why && l.labShipmentId === shipmentId) {
        await tx.orderLine.update({ where: { id: l.id }, data: { labError: { blocks: why } as unknown as Prisma.InputJsonValue } });
      }
    }
  }, HEAVY_TX_OPTIONS);
}

async function failShipment(shipmentId: string, attempt: number, code: string, at: Date, email?: SendResult): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const ids = (await tx.orderLine.findMany({ where: { labShipmentId: shipmentId }, select: { id: true } })).map((l) => l.id);
    if (ids.length > 0) await lockLines(tx, ids);
    const mine = await tx.photoLabShipment.updateMany({
      where: { id: shipmentId, status: "BUILDING", attempts: attempt },
      data: {
        status: "FAILED",
        failCode: code,
        ...(email ? { emailStatus: "failed", emailError: email.error?.slice(0, 300) ?? null } : {}),
      },
    });
    if (mine.count === 0) return;
    await releaseLines(tx, shipmentId, at);
    await tx.photoLabShipmentItem.updateMany({ where: { shipmentId, status: "PENDING" }, data: { status: "RETURNED" } });
  }, HEAVY_TX_OPTIONS);
}

async function finishShipment(shipmentId: string, attempt: number, built: readonly LabLine[], email: SendResult, at: Date): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const now = await lockLines(tx, built.map((l) => l.id));
    const shipment = await tx.photoLabShipment.findFirst({ where: { id: shipmentId, status: "BUILDING", attempts: attempt } });
    if (!shipment) return;
    await tx.photoLabShipment.update({
      where: { id: shipmentId },
      data: { status: "SENT", failCode: null, sentAt: at, readyAt: expectedReadyAt(at), emailStatus: email.status, emailError: null },
    });
    for (const l of built) {
      // What was in the archive, not what the line holds now: a later change shows as a warning.
      await tx.photoLabShipmentItem.updateMany({
        where: { shipmentId, orderLineId: l.id },
        data: { status: "SENT", fingerprint: lineFingerprint(l), groups: labGroups(planLabLine(l).files) as unknown as Prisma.InputJsonValue },
      });
    }
    // A line deleted while the archive was built went with it all the same.
    await tx.photoLabShipmentItem.updateMany({ where: { shipmentId, status: "PENDING" }, data: { status: "SENT" } });
    const mine = now.filter((l) => l.labShipmentId === shipmentId && l.labStatus === "QUEUED");
    await tx.orderLine.updateMany({
      where: { id: { in: mine.map((l) => l.id) } },
      data: { labStatus: "SENT", labStatusAt: at, productionStatus: productionStatusOfLab("SENT"), productionStatusAt: at },
    });
    await logLines(tx, mine.map((line) => ({ line, from: "QUEUED", to: "SENT" })), shipment.createdById ?? "system", { shipment: shipment.folderName });
  }, HEAVY_TX_OPTIONS);
}

/** Shipments whose function died: failed, their lines wait again. Called before anything is read or claimed. */
export async function expireStaleShipments(now: Date = new Date()): Promise<void> {
  const stale = await prisma.photoLabShipment.findMany({
    where: { status: "BUILDING", attemptAt: { lt: new Date(now.getTime() - STALE_AFTER_MS) } },
    select: { id: true, attempts: true, emailStatus: true },
  });
  for (const s of stale) await failShipment(s.id, s.attempts, s.emailStatus === "sending" ? "email_unknown" : "interrupted", now);
}

/** «Повторить»: the lines of a failed shipment that still wait go again; the archive is reused when nothing changed. */
export async function retryShipment(shipmentId: string, userId: string, now: Date = new Date()): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('photo_lab_shipment'))`;
    const shipment = await tx.photoLabShipment.findUnique({ where: { id: shipmentId }, include: { items: true } });
    if (!shipment) throw new LabError("shipment_not_found", 404);
    if (shipment.status !== "FAILED") throw new LabError("wrong_state");
    if (!(await labSettings(tx)).email) throw new LabError("no_email_settings");
    const ids = shipment.items.flatMap((i) => (i.status === "RETURNED" && i.orderLineId ? [i.orderLineId] : []));
    const lines = (await lockLines(tx, ids)).filter((l) => isWaiting(l) && planLabLine(l).blocks.length === 0);
    if (lines.length === 0) throw new LabError("nothing_to_send");
    // Another day: the lab sorts the archives by the date in the name.
    const day = dayKeyOf(now);
    const renamed =
      day === shipment.day ? {} : { day, folderName: shipmentFolderName(day, await tx.photoLabShipment.count({ where: { day } })) };
    await tx.photoLabShipment.update({
      where: { id: shipmentId },
      data: { status: "BUILDING", failCode: null, attempts: { increment: 1 }, attemptAt: now, createdById: userId, ...renamed },
    });
    await tx.photoLabShipmentItem.updateMany({ where: { shipmentId, orderLineId: { in: lines.map((l) => l.id) } }, data: { status: "PENDING" } });
    await claimLines(tx, lines, shipmentId, now);
  }, HEAVY_TX_OPTIONS);
}

/** Send the lab (and the copies) the same link once more. Its key is new every time: a wanted repeat is never swallowed. */
export async function resendShipmentEmail(shipmentId: string, deps: ShipmentDeps = {}): Promise<void> {
  const now = (deps.now ?? (() => new Date()))();
  const shipment = await prisma.photoLabShipment.findUnique({ where: { id: shipmentId }, include: { items: true } });
  if (!shipment) throw new LabError("shipment_not_found", 404);
  if (shipment.status !== "SENT" || !shipment.archiveKey || !shipment.emailAt) throw new LabError("wrong_state");
  const settings = await labSettings();
  if (!settings.email) throw new LabError("no_email_settings");
  const archiveEnd = (shipment.sentAt ?? shipment.createdAt).getTime() + ARCHIVE_DAYS * DAY_MS;
  if (archiveEnd - now.getTime() < DAY_MS) throw new LabError("archive_gone");
  // One at a time, and not twice within a minute (a double click).
  const claimed = await prisma.photoLabShipment.updateMany({
    where: { id: shipmentId, status: "SENT", emailAt: { lt: new Date(now.getTime() - 60_000) } },
    data: { emailAt: now },
  });
  if (claimed.count === 0) return;
  const expiresAt = new Date(Math.min(now.getTime() + LINK_DAYS * DAY_MS, archiveEnd));
  await prisma.photoLabShipment.update({ where: { id: shipmentId }, data: { linkExpiresAt: expiresAt } });
  const mail = labEmail({
    settings,
    folderName: shipment.folderName,
    groups: mergeLabGroups(shipment.items.filter((i) => i.status !== "BLOCKED" && i.status !== "RETURNED").map((i) => readGroups(i.groups))),
    token: shipment.linkToken,
    expiresAt,
    bytes: Number(shipment.archiveBytes ?? 0),
  });
  const sent = await deliver(mail, `photo-lab-${shipmentId}-again-${now.getTime()}`, deps.send);
  await prisma.photoLabShipment.update({
    where: { id: shipmentId },
    data: { emailTo: settings.email, emailCopies: settings.emailCopies, emailStatus: sent.status, emailError: sent.error?.slice(0, 300) ?? null },
  });
  if (sent.status === "failed") throw new LabError("email_failed", 502, sent.error);
}

export async function setShipmentReadyAt(shipmentId: string, readyAt: Date): Promise<void> {
  if (Number.isNaN(readyAt.getTime())) throw new LabError("bad_date", 400);
  const n = await prisma.photoLabShipment.updateMany({ where: { id: shipmentId, status: "SENT" }, data: { readyAt } });
  if (n.count === 0) throw new LabError("shipment_not_found", 404);
}

/** What `notifyReady` needs: orders that became ready with this write. */
export interface LabWriteResult {
  changed: number;
  readyOrders: { id: string; orderNumber: number }[];
}

/** «Получено» for these lines. Lines received already are skipped: a second click does nothing. */
export async function receiveLabLines(lineIds: readonly string[], userId: string, at: Date = new Date()): Promise<LabWriteResult> {
  return prisma.$transaction(async (tx) => {
    const lines = (await lockLines(tx, lineIds)).filter((l) => l.workPlace === "lab" && l.labStatus === "SENT");
    if (lines.length === 0) return { changed: 0, readyOrders: [] };
    await tx.orderLine.updateMany({
      where: { id: { in: lines.map((l) => l.id) } },
      data: { labStatus: "RECEIVED", labStatusAt: at, productionStatus: "DONE", productionStatusAt: at },
    });
    for (const l of lines) {
      if (!l.labShipmentId) continue;
      await tx.photoLabShipmentItem.updateMany({
        where: { shipmentId: l.labShipmentId, orderLineId: l.id },
        data: { status: "RECEIVED", receivedAt: at, receivedById: userId },
      });
    }
    await logLines(tx, lines.map((line) => ({ line, from: "SENT", to: "RECEIVED" })), userId);
    return { changed: lines.length, readyOrders: await settleOrdersOf(tx, lines, userId, at) };
  }, HEAVY_TX_OPTIONS);
}

async function settleOrdersOf(tx: Tx, lines: readonly LabLine[], userId: string, at: Date): Promise<LabWriteResult["readyOrders"]> {
  const ready: LabWriteResult["readyOrders"] = [];
  for (const order of new Map(lines.map((l) => [l.orderId, l.order])).values()) {
    if (order.deletedAt) continue;
    const s = await settleOrderPlacesInTx(tx, order.id, { userId, finish: true, at });
    if (s && s.newStatus !== s.oldStatus && s.newStatus === "READY_IN_STUDIO") ready.push({ id: order.id, orderNumber: order.orderNumber });
  }
  return ready;
}

/** The customer's «ready» e-mail of site orders; studio orders have none. Call after the response. */
export async function notifyReady(orders: LabWriteResult["readyOrders"]): Promise<void> {
  for (const o of orders) await notifyShopOrder(o.id, "ready");
}

/** Every line of a shipment that is still at the lab. */
export async function receiveShipment(shipmentId: string, userId: string, at: Date = new Date()): Promise<LabWriteResult> {
  const shipment = await prisma.photoLabShipment.findUnique({
    where: { id: shipmentId },
    select: { status: true, lines: { where: { labStatus: "SENT" }, select: { id: true } } },
  });
  if (!shipment) throw new LabError("shipment_not_found", 404);
  if (shipment.status !== "SENT") throw new LabError("wrong_state");
  return receiveLabLines(shipment.lines.map((l) => l.id), userId, at);
}

/** «Отправить заново»: a changed file, a lost or spoiled print — the line waits for the next shipment. */
export async function requeueLabLine(lineId: string, userId: string, at: Date = new Date()): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const [line] = await lockLines(tx, [lineId]);
    if (!line || line.order.deletedAt) throw new LabError("line_not_found", 404);
    const was = line.labStatus;
    if (line.workPlace !== "lab" || (was !== "SENT" && was !== "RECEIVED") || line.order.status === "DELIVERED") throw new LabError("wrong_state");
    await tx.orderLine.update({
      where: { id: lineId },
      data: { labStatus: "QUEUED", labStatusAt: at, labShipmentId: null, labError: Prisma.DbNull, productionStatus: "WAITING", productionStatusAt: at },
    });
    if (line.labShipmentId) {
      await tx.photoLabShipmentItem.updateMany({ where: { shipmentId: line.labShipmentId, orderLineId: lineId }, data: { status: "REQUEUED" } });
    }
    await logLines(tx, [{ line, from: was, to: "QUEUED" }], userId);
    await settleOrderPlacesInTx(tx, line.orderId, { userId, at });
  }, HEAVY_TX_OPTIONS);
}

/** «Уже в лаборатории»: the photos went there some other way (by hand, before this page existed). */
export async function markSentByHand(lineIds: readonly string[], userId: string, at: Date = new Date()): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const lines = (await lockLines(tx, lineIds)).filter(
      (l) => l.workPlace === "lab" && !l.order.deletedAt && !l.labShipmentId && (l.labStatus == null || l.labStatus === "QUEUED") && l.productionStatus !== "DONE",
    );
    await tx.orderLine.updateMany({
      where: { id: { in: lines.map((l) => l.id) } },
      data: { labStatus: "SENT", labStatusAt: at, labError: Prisma.DbNull, productionStatus: "PRINTING", productionStatusAt: at },
    });
    await logLines(tx, lines.map((line) => ({ line, from: line.labStatus, to: "SENT" })), userId, { byHand: true });
    // «Новый» with photos at the lab is in work.
    for (const order of new Map(lines.map((l) => [l.orderId, l.order])).values()) {
      if (order.status !== "NEW") continue;
      await tx.order.update({ where: { id: order.id }, data: { status: "IN_PROGRESS", assignedTo: userId } });
      await tx.orderLog.create({ data: { orderId: order.id, userId, action: "status_changed", field: "status", oldValue: "NEW", newValue: "IN_PROGRESS" } });
    }
    return lines.length;
  }, HEAVY_TX_OPTIONS);
}

export function readGroups(v: unknown): LabGroup[] {
  return Array.isArray(v) ? v.filter((g): g is LabGroup => typeof g?.folder === "string" && typeof g?.photos === "number") : [];
}

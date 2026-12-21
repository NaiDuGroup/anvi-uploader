import { countEn } from "@/lib/settlements/plural";
import type { OrderHistoryDictionary } from "./types";

const designs = (n: number): string => countEn(n, "design", "designs");
const named = (d: { count: number; names?: string[] }): string => (d.names ? d.names.join(", ") : designs(d.count));

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export const orderHistoryEn: OrderHistoryDictionary = {
  nowStatus: "now:",
  today: "Today",
  yesterday: "Yesterday",
  roles: {
    admin: "studio",
    superadmin: "administrator",
    workshop: "workshop",
    client: "client",
    dealer: "dealer",
    unknown: "system",
  },

  created: "created the order",
  statusChanged: "changed the status",
  statusDerived: "status changed on its own, following the items",
  lineStatusChanged: (line) => `changed the status of item ${line}`,
  urgentOn: "marked the order as urgent",
  urgentOff: "removed the urgent mark",
  paidOn: "marked the order as paid",
  paidOnline: (provider) => `paid the order online (${provider})`,
  paidOff: "marked the order as unpaid",
  priceSet: (to) => `set the price: ${to}`,
  priceChanged: (from, to) => `changed the price: ${from} → ${to}`,
  priceCleared: "removed the price",
  notesChanged: "edited the notes",
  phoneChanged: (from, to) => `changed the phone: ${from} → ${to}`,
  clientLinked: "linked the order to a saved client",
  clientNameChanged: (from, to) => `changed the client name: ${from} → ${to}`,
  clientCleared: "unlinked the order from the client",
  issueSet: (reason) => `reported a problem: ${reason}`,
  issueCleared: "cleared the problem",
  approvalFeedback: "asked for changes to the layout",
  trackingSet: (n) => `added tracking number ${n}`,
  trackingCleared: "removed the tracking number",
  shippedOn: "marked the order as shipped",
  shippedOff: "removed the shipped mark",
  fileAdded: (name) => `added file ${name}`,
  fileRemoved: (name) => `removed file ${name}`,
  fileUpdated: (name) => `changed file ${name}`,
  fileReplaced: (line, o, n) => `replaced the file of item ${line}: ${o} → ${n}`,
  fileReplacedShort: (line) => `replaced the file of item ${line}`,
  layoutFlagged: (line, reason) => `reported a file problem on item ${line}: ${reason}`,
  layoutCleared: (line) => `removed the “Waiting for file” mark from item ${line}`,
  canvasEdgeChanged: (line, white) => `changed the canvas edge of item ${line} to ${white ? "white" : "mirrored"}`,
  workshopCutChanged: (line, purcell) => `changed the cut of item ${line} to ${purcell ? "Purcell" : "guillotine"}`,
  workshopLayoutChanged: (line, butt) => `changed the layout of item ${line} to ${butt ? "butt cut" : "with bleed"}`,
  layoutFixed: (line) => `sent a new file for item ${line}`,
  deleted: "moved the order to the trash",
  restored: "restored the order from the trash",
  paymentMismatch: (paid, total) => `paid a different amount online: ${paid} instead of ${total}`,
  paymentBankPending: "paid online, the bank is still confirming it (Paynet status 3) — waiting for its answer",
  paymentNeedsCheck: "payment has been at the bank for over a day (Paynet status 3) — check manually with Paynet",
  paymentToAgree: "repeated the order after pay on delivery was turned on, the card payment is not completed — agree on the payment, check Paynet before taking money",
  paymentToAgreeUnchecked: "repeated the order after pay on delivery was turned on, the card payment could not be checked — agree on the payment, check Paynet before taking money",
  paymentAttemptsExhausted: "can no longer start an online payment (all Paynet attempts used) — contact the customer",
  dealerEdited: "changed the order",
  dealerCancelled: "cancelled the order",
  urgencyDealerOn: (fee) => `asked for the order to be urgent (${fee})`,
  urgencyDealerOff: "dropped the urgent request",
  urgencyStaffOff: (fee) => `removed urgency and the ${fee} fee`,
  urgencyFeeWaived: (fee) => `waived the ${fee} urgency fee`,
  edited: "changed the order",
  nameHintsLeft: ({ quantity, type }) =>
    [
      quantity ? "kept 1 pc although the file name says more" : null,
      type ? "kept «Paper Print» although it looks like another type" : null,
    ]
      .filter(Boolean)
      .join("; "),
  nameHintQuantity: (named, file) => `File name says ${named} pcs, the order has 1: ${file}`,
  nameHintType: (type, files) => `Looks like «${type}»: ${files}`,
  nameHintMore: (count) => `and ${count} more`,

  reason: (text) => `Reason: ${text}`,
  comment: (text) => `“${text}”`,
  previousFiles: (count) => `Previous files (${count})`,

  change: {
    lineAdded: (name, qty) => `+ ${name}${qty ? `, ${qty}` : ""}`,
    lineRemoved: (name, qty) => `− ${name}${qty ? `, ${qty}` : ""}`,
    lineQty: (name, from, to) => `${name}: ${from} → ${to}`,
    lineProduct: (from, to) => `${from} → ${to}`,
    lineFiles: (name) => `${name}: files changed`,
    lineFilesDetail: (name, d) =>
      `${name}: ${[
        d.added.length ? `${d.added.length > 1 ? "files added" : "file added"} ${d.added.join(", ")}` : null,
        d.removed.length ? `${d.removed.length > 1 ? "files removed" : "file removed"} ${d.removed.join(", ")}` : null,
        ...d.sides.map((x) => `file ${x.name} — now «${x.side}»`),
        ...d.moved.map((x) => `file ${x.name} moved from «${x.from}»${x.side ? ` as «${x.side}»` : ""}`),
        ...d.copies.map((c) => `${c.name} ${c.from} → ${c.to}`),
      ]
        .filter(Boolean)
        .join(", ")}`,
    lineSides: (name, sides) => `${name}: ${sides === 2 ? "printed on both sides" : "printed on one side"}`,
    lineCanvasEdge: (name, white) => `${name}: canvas edge — ${white ? "white" : "mirrored"}`,
    linePack: (d) =>
      `Card batch: ${[
        d.became ? `the line became a batch (${designs(d.became)})` : null,
        d.ended ? "the line is no longer a batch" : null,
        d.added ? `added: ${named(d.added)}` : null,
        d.removed ? `removed: ${named(d.removed)}` : null,
        d.backs ? `backs changed (${designs(d.backs)})` : null,
        ...(d.setCopies ?? []).map((c) => `${c.set == null ? "" : `set «${c.set}» — `}${c.to} pcs of each design instead of ${c.from}`),
        ...(d.copies ?? []).map((c) => `${c.name} ${c.from} → ${c.to} pcs`),
        d.moreCopies ? `quantity changed (${designs(d.moreCopies)})` : null,
        d.renamed && d.renamed.length <= 3 ? d.renamed.map((r) => `set «${r.from || "no name"}» is now «${r.to || "no name"}»`).join(", ") : null,
        d.renamed && d.renamed.length > 3 ? `sets renamed (${d.renamed.length})` : null,
        d.regrouped ? `moved to another set: ${designs(d.regrouped)}` : null,
        d.mixed === true ? "sets together on the sheets" : d.mixed === false ? "every set on its own sheets" : null,
        d.reordered ? "designs in another order" : null,
      ]
        .filter(Boolean)
        .join(", ")}`,
    lineOptions: (name) => `${name}: other options`,
    price: (from, to) => `Price: ${from} → ${to}`,
    client: (from, to) => `Client: ${from} → ${to}`,
    phone: (from, to) => `Phone: ${from} → ${to}`,
    notes: "notes edited",
  },
  money: (mdl) => `${num(mdl)} MDL`,
  pcs: (n) => `${n} pcs`,
  cyrillicLineNames: false,
  empty: "—",
};

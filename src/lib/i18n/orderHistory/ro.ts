import { countRo } from "@/lib/settlements/plural";
import type { OrderHistoryDictionary } from "./types";

const designs = (n: number): string => countRo(n, "machetă", "machete");
const named = (d: { count: number; names?: string[] }): string => (d.names ? d.names.join(", ") : designs(d.count));

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export const orderHistoryRo: OrderHistoryDictionary = {
  nowStatus: "acum:",
  today: "Azi",
  yesterday: "Ieri",
  roles: {
    admin: "studio",
    superadmin: "administrator",
    workshop: "atelier",
    client: "client",
    dealer: "dealer",
    unknown: "sistem",
  },

  created: "a creat comanda",
  statusChanged: "a schimbat statusul",
  statusDerived: "statusul s-a schimbat singur, după poziții",
  lineStatusChanged: (line) => `a schimbat statusul poziției ${line}`,
  urgentOn: "a marcat comanda ca urgentă",
  urgentOff: "a scos marcajul de urgență",
  paidOn: "a marcat comanda ca achitată",
  paidOnline: (provider) => `a achitat comanda online (${provider})`,
  paidOff: "a marcat comanda ca neachitată",
  priceSet: (to) => `a stabilit prețul: ${to}`,
  priceChanged: (from, to) => `a schimbat prețul: ${from} → ${to}`,
  priceCleared: "a șters prețul",
  notesChanged: "a modificat notițele",
  phoneChanged: (from, to) => `a schimbat telefonul: ${from} → ${to}`,
  clientLinked: "a legat comanda de un client din listă",
  clientNameChanged: (from, to) => `a schimbat numele clientului: ${from} → ${to}`,
  clientCleared: "a dezlegat comanda de client",
  issueSet: (reason) => `a notat o problemă: ${reason}`,
  issueCleared: "a șters problema",
  approvalFeedback: "a cerut modificări la machetă",
  trackingSet: (n) => `a adăugat numărul de urmărire ${n}`,
  trackingCleared: "a șters numărul de urmărire",
  shippedOn: "a marcat comanda ca expediată",
  shippedOff: "a anulat marcajul „expediată”",
  fileAdded: (name) => `a adăugat fișierul ${name}`,
  fileRemoved: (name) => `a șters fișierul ${name}`,
  fileUpdated: (name) => `a modificat fișierul ${name}`,
  fileReplaced: (line, o, n) => `a înlocuit fișierul la poziția ${line}: ${o} → ${n}`,
  fileReplacedShort: (line) => `a înlocuit fișierul la poziția ${line}`,
  layoutFlagged: (line, reason) => `a semnalat o problemă cu fișierul la poziția ${line}: ${reason}`,
  layoutCleared: (line) => `a scos marcajul „Așteaptă fișier” la poziția ${line}`,
  canvasEdgeChanged: (line, white) => `a schimbat marginea pânzei la poziția ${line}: ${white ? "albă" : "în oglindă"}`,
  workshopCutChanged: (line, purcell) => `a schimbat tăierea la poziția ${line}: ${purcell ? "Purcell" : "ghilotină"}`,
  workshopLayoutChanged: (line, butt) => `a schimbat amplasarea la poziția ${line}: ${butt ? "cap la cap" : "cu margini de tăiere"}`,
  layoutFixed: (line) => `a trimis un fișier nou la poziția ${line}`,
  deleted: "a mutat comanda în coș",
  restored: "a restabilit comanda din coș",
  paymentMismatch: (paid, total) => `a plătit online altă sumă: ${paid} în loc de ${total}`,
  paymentBankPending: "a plătit online, banca încă confirmă plata (Paynet, status 3) — așteptăm răspunsul",
  paymentNeedsCheck: "plata stă la bancă de peste o zi (Paynet, status 3) — verificați manual cu Paynet",
  paymentToAgree: "a repetat comanda după activarea «Plata la primire», plata cu cardul nu e finalizată — conveniți asupra plății, verificați Paynet înainte de a lua banii",
  paymentToAgreeUnchecked: "a repetat comanda după activarea «Plata la primire», plata cu cardul nu a putut fi verificată — conveniți asupra plății, verificați Paynet înainte de a lua banii",
  paymentAttemptsExhausted: "nu mai poate porni plata online (toate încercările Paynet folosite) — contactați clientul",
  dealerEdited: "a modificat comanda",
  dealerCancelled: "a anulat comanda",
  urgencyDealerOn: (fee) => `a cerut comanda urgentă (${fee})`,
  urgencyDealerOff: "a renunțat la urgență",
  urgencyStaffOff: (fee) => `a scos urgența și suprataxa de ${fee}`,
  urgencyFeeWaived: (fee) => `a anulat suprataxa de urgență de ${fee}`,
  edited: "a modificat comanda",
  nameHintsLeft: ({ quantity, type }) =>
    [
      quantity ? "a lăsat 1 buc, deși în numele fișierului e mai mult" : null,
      type ? "a lăsat «Tipărire pe hârtie», deși pare alt tip" : null,
    ]
      .filter(Boolean)
      .join("; "),
  nameHintQuantity: (named, file) => `În numele fișierului ${named} buc, în comandă 1: ${file}`,
  nameHintType: (type, files) => `Pare a fi «${type}»: ${files}`,
  nameHintMore: (count) => `și încă ${count}`,

  reason: (text) => `Motiv: ${text}`,
  comment: (text) => `„${text}”`,
  previousFiles: (count) => `Fișiere vechi (${count})`,

  change: {
    lineAdded: (name, qty) => `+ ${name}${qty ? `, ${qty}` : ""}`,
    lineRemoved: (name, qty) => `− ${name}${qty ? `, ${qty}` : ""}`,
    lineQty: (name, from, to) => `${name}: ${from} → ${to}`,
    lineProduct: (from, to) => `${from} → ${to}`,
    lineFiles: (name) => `${name}: fișiere modificate`,
    lineFilesDetail: (name, d) =>
      `${name}: ${[
        d.added.length ? `${d.added.length > 1 ? "fișiere adăugate" : "fișier adăugat"} ${d.added.join(", ")}` : null,
        d.removed.length ? `${d.removed.length > 1 ? "fișiere șterse" : "fișier șters"} ${d.removed.join(", ")}` : null,
        ...d.sides.map((x) => `fișierul ${x.name} — acum «${x.side}»`),
        ...d.moved.map((x) => `fișierul ${x.name} mutat din «${x.from}»${x.side ? ` ca «${x.side}»` : ""}`),
        ...d.copies.map((c) => `${c.name} ${c.from} → ${c.to}`),
      ]
        .filter(Boolean)
        .join(", ")}`,
    lineSides: (name, sides) => `${name}: ${sides === 2 ? "imprimare pe ambele fețe" : "imprimare pe o singură față"}`,
    lineCanvasEdge: (name, white) => `${name}: marginea pânzei — ${white ? "albă" : "în oglindă"}`,
    linePack: (d) =>
      `Pachet de carduri: ${[
        d.became ? `poziția a devenit pachet (${designs(d.became)})` : null,
        d.ended ? "poziția nu mai este pachet" : null,
        d.added ? `adăugate: ${named(d.added)}` : null,
        d.removed ? `scoase: ${named(d.removed)}` : null,
        d.backs ? `versouri schimbate (${designs(d.backs)})` : null,
        ...(d.setCopies ?? []).map((c) => `${c.set == null ? "" : `setul «${c.set}» — `}câte ${c.to} buc. din fiecare machetă în loc de ${c.from}`),
        ...(d.copies ?? []).map((c) => `${c.name} ${c.from} → ${c.to} buc.`),
        d.moreCopies ? `cantitate schimbată (${designs(d.moreCopies)})` : null,
        d.renamed && d.renamed.length <= 3 ? d.renamed.map((r) => `setul «${r.from || "fără nume"}» este acum «${r.to || "fără nume"}»`).join(", ") : null,
        d.renamed && d.renamed.length > 3 ? `seturi redenumite (${d.renamed.length})` : null,
        d.regrouped ? `mutate în alt set: ${designs(d.regrouped)}` : null,
        d.mixed === true ? "seturile împreună pe foi" : d.mixed === false ? "fiecare set pe foile lui" : null,
        d.reordered ? "ordinea machetelor schimbată" : null,
      ]
        .filter(Boolean)
        .join(", ")}`,
    lineOptions: (name) => `${name}: alte opțiuni`,
    price: (from, to) => `Preț: ${from} → ${to}`,
    client: (from, to) => `Client: ${from} → ${to}`,
    phone: (from, to) => `Telefon: ${from} → ${to}`,
    notes: "notițe modificate",
  },
  money: (mdl) => `${num(mdl)} lei`,
  pcs: (n) => `${n} buc`,
  cyrillicLineNames: false,
  empty: "—",
};

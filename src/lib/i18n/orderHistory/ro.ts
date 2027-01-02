import { countRo } from "@/lib/settlements/plural";
import type { OrderHistoryDictionary } from "./types";

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/** «1–4» for a run, «1, 3» otherwise. */
const range = (p: readonly number[]) =>
  p.length > 2 && p.every((n, i) => i === 0 || n === p[i - 1]! + 1) ? `${p[0]}–${p[p.length - 1]}` : p.join(", ");

/** «19 poziții», «20 de poziții». */
const positionsWord = (n: number) => {
  if (n === 1) return "poziție";
  const m100 = n % 100;
  return m100 === 0 || m100 >= 20 ? "de poziții" : "poziții";
};

const designs = (n: number) => countRo(n, "machetă", "machete");
const setName = (s: string | null) => (s ? `«${s}»` : "fără nume");

export const orderHistoryRo: OrderHistoryDictionary = {
  pagesChanged: (from, to) => `pagini: erau ${from ?? "?"}, acum ${to ?? "?"}`,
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
  workshopSheetChanged: (line, sheet) => `a schimbat foaia de tipar la poziția ${line}: ${sheet}`,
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
    blocks: { added: "Adăugat", removed: "Șters", changed: "Modificat" },
    otherLine: "Poziție",
    lineCount: (count, qty) => `${count} ${positionsWord(count)}${qty ? ` a câte ${qty}` : ""}`,
    positions: (p) => `${p.length > 1 ? "pozițiile" : "poziția"}\u00a0${range(p)}`,
    positionFiles: (position, files) => `Poziția ${position}: ${files}`,
    files: (files) => `Fișiere: ${files}`,
    nameParts: {
      "Фотомагниты": "Magnet foto",
      "мат": "mat",
      "глянец": "lucios",
      "2 стороны": "2 fețe",
      "1 сторона": "1 față",
      "изделия клиента": "produsele clientului",
      "изделие клиента": "produsul clientului",
      "наклейки": "autocolante",
      color: "color",
      bw: "alb-negru",
    },
    was: (from, to) => `era ${from} → acum ${to}`,
    productChanged: "produsul a fost înlocuit",
    quantity: (from, to) => `era ${from} → acum ${to}`,
    sides: (sides) => (sides === 2 ? "acum se imprimă pe ambele fețe" : "acum se imprimă pe o singură față"),
    canvasEdge: (white) => `marginea pânzei e acum ${white ? "albă" : "în oglindă"}`,
    filesChanged: "fișiere modificate",
    filesAdded: (count, names) => `${count > 1 ? "fișiere adăugate" : "fișier adăugat"}: ${names}`,
    filesRemoved: (count, names) => `${count > 1 ? "fișiere șterse" : "fișier șters"}: ${names}`,
    fileSide: (name, side) => `fișierul ${name} — acum «${side}»`,
    fileMoved: (name, from, side) => `fișierul ${name} mutat din «${from}»${side ? ` ca «${side}»` : ""}`,
    fileCopies: (name, from, to) => `fișierul ${name}: era ${from} → acum ${to}`,
    pack: {
      became: (n) => `acum e un pachet de fișiere, ${designs(n)}`,
      ended: "acum nu mai e un pachet de fișiere",
      added: (n, names) => (names ? `${n > 1 ? "machete adăugate" : "machetă adăugată"}: ${names}` : `adăugat ${designs(n)}`),
      removed: (n, names) => (names ? `${n > 1 ? "machete șterse" : "machetă ștearsă"}: ${names}` : `șters ${designs(n)}`),
      backs: (n) => `verso schimbat la ${designs(n)}`,
      setCopies: (set, from, to) => `${set ? `setul «${set}», ` : ""}fiecare machetă: era ${from} → acum ${to}`,
      moreCopies: (n) => `cantitate schimbată la ${designs(n)}`,
      renamed: (from, to) => `numele setului: era ${setName(from)} → acum ${setName(to)}`,
      renamedMany: (n) => `s-au schimbat numele seturilor (${n})`,
      regrouped: (n) => `${designs(n)} mutate în alt set`,
      mixed: (together) => (together ? "seturile sunt acum împreună pe foi" : "fiecare set e acum pe foile lui"),
      reordered: "s-a schimbat ordinea machetelor",
      apart: "nu se mai asamblează în calendar / bloc",
      exactSize: (on) => (on ? "imaginile se tipăresc exact la dimensiune, fără micșorare" : "imaginile se micșorează din nou puțin pentru tăiere"),
      headUpBacks: (on) => (on ? "versoul e acum cu capul în sus, ca la carte" : "versoul se întoarce acum peste marginea de sus"),
    },
    options: "s-au schimbat parametrii de imprimare",
    optionsMore: "s-au schimbat și alți parametri de imprimare",
    param: {
      size: "dimensiune",
      printSize: "dimensiunea imprimării",
      garmentSizes: "mărimi",
      finishing: "finisare",
      sticker: "sticker",
      colorMode: "culoarea imprimării",
      itemColor: "culoarea produsului",
      item: "produs",
      comment: "comentariu",
    },
    paramSet: (to) => `adăugat «${to}»`,
    paramCleared: (from) => `scos «${from}»`,
    paramChanged: (label) => `${label}: modificat`,
    colorMode: { color: "color", bw: "alb-negru" },
    cm: (size) => `${size.replace(/\./g, ",")} cm`,
    price: {
      label: "Preț",
      was: (from, to) => `${from ? `era ${from}` : "nu era indicat"} → ${to ? (from ? `acum ${to}` : to) : "scos"}`,
    },
    client: {
      label: "Client",
      was: (from, to) => `${from ? `era ${from}` : "nu era indicat"} → ${to ? (from ? `acum ${to}` : to) : "scos"}`,
    },
    phone: {
      label: "Telefon",
      was: (from, to) => `${from ? `era ${from}` : "nu era indicat"} → ${to ? (from ? `acum ${to}` : to) : "scos"}`,
    },
    notes: {
      label: "Notițe",
      changed: "Notițe modificate",
      added: (text) => `adăugat: «${text}»`,
      removed: (text) => `scos: «${text}»`,
    },
  },
  money: (mdl) => `${num(mdl)} lei`,
  pcs: (n) => `${n} buc`,
  cyrillicLineNames: false,
  empty: "—",
  notSet: "neindicat",
};

import { countRo } from "@/lib/settlements/plural";
import type { PostcardPackBoardDictionary } from "./types";

const designs = (n: number): string => countRo(n, "machetă", "machete");

export const postcardPackBoardRo: PostcardPackBoardDictionary = {
  summary: (d, sets, pieces, sheets) =>
    [
      `Pachet: ${designs(d)}`,
      sets > 1 ? countRo(sets, "set", "seturi") : null,
      `${pieces} buc.`,
      sheets != null ? countRo(sheets, "foaie", "foi") : null,
    ]
      .filter(Boolean)
      .join(" · "),
  setsMixed: "Seturile împreună pe foi",
  setsSeparate: "Fiecare set pe foile lui",
  sheetOf: (from, to, total) => (from === to ? `Foaia ${from} din ${total}` : `Foile ${from}–${to} din ${total}`),
  mixedSheet: "seturi diferite",
  prevSheet: "Foaia anterioară",
  nextSheet: "Foaia următoare",
  front: "Față",
  back: "Verso",
  backTitle: "Versoul fiecărui card este arătat în locul feței lui",
  noSet: "Fără set",
  setLine: (d, pieces, sheets) => [designs(d), `${pieces} buc.`, sheets ? `foile ${sheets}` : null].filter(Boolean).join(" · "),
  copies: (n) => `× ${n}`,
  noBack: "fără verso",
  fileGone: "fișierul lipsește",
  showAll: (d) => `Arată tot: ${designs(d)}`,
  collapse: "Restrânge",
  download: "Descarcă macheta",
  downloadTitle: "PDF pentru Ricoh: toate foile pachetului în ordine, fiecare card cu versoul lui",
  building: "Se pregătește…",
  buildingPart: (part) => `Se pregătește fișierul ${part}…`,
  resume: (sheet) => `Continuă de la foaia ${sheet}`,
  printOnce: (n) => (n === 1 ? "Fișierul are 1 foaie — se tipărește o singură dată" : `Fișierul are deja toate cele ${countRo(n, "foaie", "foi")} — se tipărește o singură dată`),
  partsDone: (files, n) => `În ${countRo(files, "fișier", "fișiere")} sunt deja toate cele ${countRo(n, "foaie", "foi")} — fiecare fișier se tipărește o singură dată, în ordine`,
  failed: "Macheta nu a putut fi pregătită. Încercați din nou",
  noFile: "Poziția nu are fișiere",
  duplexHint: "Tipar față-verso: întoarcere pe latura lungă a foii. Verificați mai întâi o foaie",
  guillotineOnly: "Pachetul se taie la ghilotină. Purcell, «Cap la cap» și «Machetă comună» nu merg încă pentru el",
  notInGang: (n) => `Pachetele de carduri (${n}) nu apar aici: au fișierul lor «Descarcă macheta»`,
};

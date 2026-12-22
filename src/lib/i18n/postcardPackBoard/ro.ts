import { isPostcardCalendar } from "@/lib/postcard/postcardPack";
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
  assembly: (b) => {
    const [min, max] = b.leaves;
    const leaves = min === max ? countRo(max, "foaie", "foi") : `${min}–${countRo(max, "foaie", "foi")}`;
    return [
      `${isPostcardCalendar(b) ? "Calendar" : "Bloc"}: ${b.titles > 1 ? `${countRo(b.titles, "model", "modele")} a câte ` : ""}${b.books} buc. × ${leaves}`,
      b.binding === "spiral" ? (b.edge === "top" ? "spirală sus" : "spirală în stânga") : "fără spirală",
    ].join(", ");
  },
  assemblySteps: (b, perSheet) =>
    [
      "Fișierul se tipărește o singură dată. Foaia 1 deasupra, cu fața în sus; foile nu se amestecă",
      b.titles > 1 ? "Fiecare set e un teanc aparte: se taie și se adună separat" : null,
      perSheet > 1
        ? "Se taie în teancuri, fără a amesteca foile. Apoi teancurile se pun unul peste altul după numerele din schemă: 1 deasupra, sub el 2 și mai departe. Teancul 1 e cel cu prima pagină deasupra. Dacă tăiați de mai multe ori, adunați întâi tot teancul 1"
        : "Se taie în teancuri, pe rând: paginile sunt deja adunate",
      b.binding === "spiral" ? `Se separă câte unul. Spirala ${b.edge === "top" ? "sus" : "în stânga"}` : "Se separă câte unul. Fără spirală",
    ].filter((s): s is string => s != null),
  pile: (n) => `Teancul ${n}`,
  setsMixed: "Seturile împreună pe foi",
  setsSeparate: "Fiecare set pe foile lui",
  sheetOf: (from, to, total) => (from === to ? `Foaia ${from} din ${total}` : `Foile ${from}–${to} din ${total}`),
  mixedSheet: "seturi diferite",
  prevSheet: "Foaia anterioară",
  nextSheet: "Foaia următoare",
  front: "Față",
  back: "Verso",
  backTitle: "Versoul fiecărui card este arătat în locul feței lui, întors așa cum se va tipări",
  exactSizeChip: "Dimensiune exactă 1:1",
  exactSizeTitle: "Imaginea nu e micșorată, dincolo de linia de tăiere continuă culoarea marginii. Tipăriți la scara 100 %",
  headUpChip: "Verso ca la carte",
  headUpTitle: "Partea de sus a versoului e acolo unde e partea de sus a feței",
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
  printOnce: (n) => `Toate copiile sunt deja în machetă: fiecare fișier descărcat se tipărește o singură dată (în total ${countRo(n, "foaie", "foi")})`,
  partsDone: (files, n) => `În ${countRo(files, "fișier", "fișiere")} sunt deja toate cele ${countRo(n, "foaie", "foi")} — fiecare fișier se tipărește o singură dată, în ordine`,
  failed: "Macheta nu a putut fi pregătită. Încercați din nou",
  noFile: "Poziția nu are fișiere",
  duplexHint: "Tipar față-verso: întoarcere pe latura lungă a foii. Verificați mai întâi o foaie",
  guillotineOnly: "Pachetul se taie la ghilotină. Purcell, «Cap la cap» și «Machetă comună» nu merg încă pentru el",
  notInGang: (n) => `Pachetele de carduri (${n}) nu apar aici: au fișierul lor «Descarcă macheta»`,
};

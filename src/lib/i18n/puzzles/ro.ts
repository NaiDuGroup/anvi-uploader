import { FLAT_SHEET_SIZES } from "@/lib/sublimation/flatSheet";
import type { PuzzlesDictionary } from "./types";

const prints = (n: number): string => `${n} ${n === 1 ? "imprimare" : "imprimări"}`;
const cm = (s: { widthCm: number; heightCm: number }): string =>
  `${s.widthCm.toLocaleString("ro", { maximumFractionDigits: 2 })} × ${s.heightCm.toLocaleString("ro", { maximumFractionDigits: 2 })} cm`;

export const puzzlesRo: PuzzlesDictionary = {
  stock: {
    title: "Puzzle: dimensiune și coală",
    blankSize: "Dimensiunea puzzle-ului",
    bleed: "Margine (bleed) pe fiecare latură",
    bleedUnit: "mm",
    fileSize: (size) => `Fișier pentru tipar: ${size}`,
    fileSizeMissing: "Indicați dimensiunea puzzle-ului și marginea: din ele rezultă dimensiunea fișierului.",
    sheet: "Coală",
    sheetHint: "Atelierul tipărește fișierul în mărime naturală. Dacă fișierul nu încape pe A3, alegeți A3+.",
    sheetTooSmall: (sheet) => `Fișierul nu încape pe coala ${sheet}`,
    dealerPending: "Nu există preț de dealer: comanda dealerului va aștepta prețul dvs.",
  },
  sizes: (blank, file) => (blank ? `puzzle ${blank}, fișier ${file}` : `fișier ${file}`),
  artwork: {
    ratioOff: (file) => `Proporțiile fișierului diferă de puzzle (fișier ${file}): pe margini vor rămâne câmpuri albe`,
    cropped: (file, pct) => `Proporțiile fișierului diferă de puzzle (fișier ${file}): imaginea acoperă tot puzzle-ul, pe margini se taie ${pct} %`,
    lowRes: (dpi, size) => `Prea puțini pixeli: ${dpi} dpi la ${size} — va ieși neclar (minim 150, ideal 300)`,
    turned: "Imaginea este culcată — rotită, pe puzzle stă după dimensiunea fișierului",
  },
  sheets: {
    cta: (n) => (n === 0 ? "Puzzle: coli" : `Puzzle · ${prints(n)}`),
    nothing: "Nu sunt puzzle-uri cu statutul «Trimis în atelier»",
    title: "Puzzle: asamblează colile și trimite la tipar",
    fresh: (n, o) => `Gata de tipar: ${prints(n)} din ${o} ${o === 1 ? "comandă" : "comenzi"}`,
    skipped: (n) => `Deja se tipăresc / gata: ${prints(n)} — le sărim`,
    sheetCount: (counts) => {
      const parts = (Object.keys(counts) as (keyof typeof counts)[])
        .filter((f) => (counts[f] ?? 0) > 0)
        .map((f) => `${counts[f]} ${counts[f] === 1 ? "coală" : "coli"} ${FLAT_SHEET_SIZES[f].label}`);
      return `Se va asambla: 1 PDF · ${parts.join(" + ") || "0 coli"}`;
    },
    geometryHint:
      "Fișierul puzzle-ului (puzzle + margini) în mărime naturală, 300 DPI, fără contur și linii de tăiere: marginea este câmpul. Puzzle-urile mici — câteva pe coală, rotite dacă așa încap mai multe. Nu se oglindește, ca și colile de căni. Tipăriți la scara 100%.",
    aspectWarnings: (n) => `Verificați ${n} ${n === 1 ? "fișier" : "fișiere"}: proporțiile diferă de puzzle: se taie marginea sau rămân câmpuri albe`,
    problemsTitle: "Nu intră în coli:",
    qualityTitle: "Verificați imaginile:",
    problem: (p) => {
      switch (p.code) {
        case "no_price":
          return "comandă fără preț — stabiliți întâi prețul";
        case "held":
          return "așteaptă un fișier nou de la client";
        case "unsupported_file":
          return `fișierul «${p.fileName}» nu este imagine (e nevoie de PNG sau JPG)`;
        case "no_file":
          return "nu are fișier";
        case "no_front":
          return "nu are fișier pentru față";
        case "no_back":
          return "nu are fișier pentru verso";
        case "file_count":
          return `${p.files} fișiere, ${p.quantity} puzzle-uri — nu e clar câte din fiecare`;
        case "no_size":
          return "poziția nu are dimensiunea fișierului — alegeți din nou puzzle-ul în comandă";
        case "too_big":
          return `fișierul ${cm(p.size)} nu încape pe coala ${FLAT_SHEET_SIZES[p.sheet].label} — alegeți o coală mai mare pe fișa produsului`;
      }
    },
    historyListTitle: "Istoricul colilor de puzzle",
    historyTab: "Puzzle",
    historyHint: "Colile pentru puzzle se asamblează pe panoul atelierului, secțiunea «Sublimare». Aici sunt fișierele gata.",
  },
};

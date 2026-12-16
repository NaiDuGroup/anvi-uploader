import { FLAT_SHEET_SIZES } from "@/lib/sublimation/flatSheet";
import type { PuzzlesDictionary } from "@/lib/i18n/puzzles/types";

const prints = (n: number): string => `${n} ${n === 1 ? "imprimare" : "imprimări"}`;
const cm = (s: { widthCm: number; heightCm: number }): string =>
  `${s.widthCm.toLocaleString("ro", { maximumFractionDigits: 2 })} × ${s.heightCm.toLocaleString("ro", { maximumFractionDigits: 2 })} cm`;

export const xmasBallsRo: PuzzlesDictionary = {
  stock: {
    title: "Glob de Crăciun: insert și coală",
    blankSize: "Dimensiunea insertului",
    bleed: "Margine (bleed) pe fiecare latură",
    bleedUnit: "mm",
    fileSize: (size) => `Fișier pentru tipar: ${size}`,
    fileSizeMissing: "Indicați dimensiunea insertului și marginea: din ele rezultă dimensiunea fișierului.",
    sheet: "Coală",
    sheetHint: "Atelierul tipărește fișierul în mărime naturală, fără contur și linii de tăiere: insertul e rotund, pătratul se tipărește întreg.",
    sheetTooSmall: (sheet) => `Fișierul nu încape pe coala ${sheet}`,
    dealerPending: "Nu există preț de dealer: comanda dealerului va aștepta prețul dvs.",
  },
  sizes: (blank, file) => (blank ? `insert ${blank}, fișier ${file}` : `fișier ${file}`),
  artwork: {
    ratioOff: (file) => `Imaginea nu este pătrată (fișier ${file}): pe margini rămân câmpuri albe`,
    cropped: (file, pct) => `Imaginea nu este chiar pătrată (fișier ${file}): umple tot fișierul, pe margini se taie ${pct} %`,
    lowRes: (dpi, size) => `Prea puțini pixeli: ${dpi} dpi la ${size} — va ieși neclar (minim 150, ideal 300)`,
    turned: "Imaginea e culcată — rotită",
  },
  sheets: {
    cta: (n) => (n === 0 ? "Globuri de Crăciun: coli" : `Globuri de Crăciun · ${prints(n)}`),
    nothing: "Nu sunt globuri de Crăciun «Trimise în atelier»",
    title: "Globuri de Crăciun: asamblează colile și trimite la tipar",
    fresh: (n, o) => `Gata de tipar: ${prints(n)} din ${o} ${o === 1 ? "comandă" : "comenzi"}`,
    skipped: (n) => `Deja în tipar / gata: ${prints(n)} — omitem`,
    sheetCount: (counts) => {
      const parts = (Object.keys(counts) as (keyof typeof counts)[])
        .filter((f) => (counts[f] ?? 0) > 0)
        .map((f) => `${counts[f]} ${counts[f] === 1 ? "coală" : "coli"} ${FLAT_SHEET_SIZES[f].label}`);
      return `Se va asambla: 1 PDF · ${parts.join(" + ") || "0 coli"}`;
    },
    geometryHint:
      "Fișierul globului (insert Ø 50 mm + 2 mm margine pe fiecare latură = 54 × 54 mm) în mărime naturală, 300 DPI, fără contur și linii de tăiere. Mai multe pătrate pe o coală A4. Nu se oglindește, ca la colile de căni. Tipăriți la scara 100%. Presa: 180 °C, 45–60 s.",
    aspectWarnings: (n) => `Verificați ${n} ${n === 1 ? "fișier" : "fișiere"}: imaginea nu e pătrată — se taie marginea sau rămân câmpuri albe`,
    problemsTitle: "Nu intră în coli:",
    qualityTitle: "Verificați imaginile:",
    problem: (p) => {
      switch (p.code) {
        case "no_price":
          return "comandă fără preț — stabiliți întâi prețul";
        case "held":
          return "așteaptă un fișier nou de la client";
        case "unsupported_file":
          return `fișierul «${p.fileName}» nu este o imagine (e nevoie de PNG sau JPG)`;
        case "no_file":
          return "nu există fișier";
        case "no_front":
          return "nu există fișier pentru față";
        case "no_back":
          return "nu există fișier pentru verso";
        case "file_count":
          return `${p.files} fișiere, ${p.quantity} globuri — nu e clar câte din fiecare`;
        case "no_size":
          return "poziția nu are dimensiunea fișierului — alegeți din nou globul în comandă";
        case "too_big":
          return `fișierul ${cm(p.size)} nu încape pe coala ${FLAT_SHEET_SIZES[p.sheet].label} — alegeți o coală mai mare pe fișa produsului`;
      }
    },
    historyListTitle: "Istoricul colilor de globuri",
    historyTab: "Globuri de Crăciun",
    historyHint: "Colile pentru globuri se asamblează pe tabla atelierului, secțiunea «Sublimare». Aici sunt fișierele gata.",
  },
};

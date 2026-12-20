import type { PillowsDictionary } from "./types";

export const pillowsRo: PillowsDictionary = {
  stock: {
    title: "Componență și a doua parte",
    hint: "Dacă produsul se asamblează din două articole (husă + umplutură), alegeți al doilea: comanda le scade pe ambele din stoc.",
    component: "Se scade împreună cu el",
    componentNone: "Nimic",
    componentSearch: "Denumire sau cod",
    perPiece: "La 1 buc.",
    secondSide: "A doua parte, retail",
    secondSideHint: "Supliment pentru imprimare pe a doua parte, lei per buc. Gol — nu oferim a doua parte.",
    secondSideDealer: "A doua parte, dealer",
    canAssemble: (total, own, name, part) => `Se pot asambla: ${total} buc. (acest articol ${own}, „${name}” ${part})`,
    cost: (own, part, total) => `Cost: ${own} + ${part} = ${total} lei`,
    costUnknown: "fără preț",
    dealerPending: "Nu există preț de dealer: comanda dealerului va aștepta prețul dvs.",
    dealerSecondSidePending: "Nu există supliment de dealer pentru a doua parte: o astfel de comandă va aștepta prețul dvs.",
    printSize: "Dimensiunea imprimării",
    printSizeHint: "Dimensiunea machetei în constructorul de pe site. Fișierul propriu se imprimă întreg, până la 29×36 cm, indiferent de valoarea de aici.",
    errors: {
      component_self: "Articolul nu poate face parte din propria componență",
      component_not_found: "Al doilea articol nu a fost găsit — reîncărcați pagina",
      component_nested: "Nu se poate: unul dintre articole face deja parte din altă componență",
      component_not_allowed:
        "Acest articol nu poate fi adăugat: se vinde el însuși cu imprimare, este consumabil sau nu se numără în bucăți",
      component_owner_not_supported: "Componența funcționează doar la articolele cu imprimare prin sublimare (în afară de căni)",
      used_as_component: (skus) => `Nu se poate șterge: articolul face parte din componența ${skus}`,
      component_link_conflict: (skus) => `Scoateți mai întâi componența la ${skus}: cu această metodă de imprimare nu funcționează`,
    },
  },
  sheets: {
    cta: (n) => (n === 0 ? "Perne: coli A3" : `Perne A3 · ${n} ${n === 1 ? "imprimare" : "imprimări"}`),
    nothing: "Nu sunt perne în statutul „Trimis la atelier”",
    title: "Perne: asamblează colile A3 și trimite la tipar",
    fresh: (n, o) =>
      `Gata de tipar: ${n} ${n === 1 ? "imprimare" : "imprimări"} din ${o} ${o === 1 ? "comandă" : "comenzi"}`,
    skipped: (n) => `Deja la tipar / gata: ${n} ${n === 1 ? "imprimare" : "imprimări"} — se omit`,
    sheetCount: (n) => `Se vor asambla: 1 PDF · ${n} ${n === 1 ? "coală" : "coli"} A3`,
    geometryHint:
      "A3 (29,7×42 cm), 300 DPI · macheta întreagă, până la 29×36 cm, fără chenar. O imagine lată stă culcată pe coală. Imaginea nu este oglindită, la fel ca pe colile de căni. Imprimați la scara 100%.",
    start: "Asamblează și trimite",
    aspectWarnings: (n) =>
      `Verifică ${n} ${n === 1 ? "machetă" : "machete"}: proporțiile diferă de dimensiunea imprimării, va rămâne spațiu alb pe margini`,
    problemsTitle: "Nu intră în coli:",
    qualityTitle: "Verificați imaginile:",
    problem: (p) => {
      switch (p.code) {
        case "no_price":
          return "comandă fără preț — stabiliți mai întâi prețul";
        case "held":
          return "așteaptă un fișier nou de la client";
        case "unsupported_file":
          return `fișierul „${p.fileName}” nu este imagine (e nevoie de PNG sau JPG)`;
        case "no_file":
          return "lipsește fișierul";
        case "no_front":
          return "lipsește fișierul pentru față";
        case "no_back":
          return "lipsește fișierul pentru verso";
        case "file_count":
          return `${p.files} fișiere la ${p.quantity} perne — nu este clar câte se imprimă din fiecare`;
      }
    },
    historyTab: "Perne",
    historyHint: "Colile A3 pentru perne se asamblează pe panoul atelierului, la „Sublimare”. Aici sunt fișierele gata.",
  },
  artwork: {
    lowRes: (dpi, size) => `Puțini pixeli: ${dpi} dpi la imprimarea de ${size} — va ieși neclar (minimum 150, mai bine 300)`,
    size: (size) => `Dimensiunea imprimării: ${size}`,
    max: "machetă până la 29×36 cm",
    maxNote: "Macheta — maximum 29×36 cm (coală A3). Un fișier mai mare se micșorează proporțional și se imprimă centrat pe pernă.",
    shrunk: (file, print) => `Fișierul dvs. ${file} va fi imprimat ${print}`,
    missingSide: {
      front: "Lipsește fișierul pentru față. Comanda se poate salva, dar atelierul nu va asambla colile fără fișier.",
      back: "Lipsește fișierul pentru verso. Comanda se poate salva, dar atelierul nu va asambla colile fără fișier.",
    },
  },
  run: {
    checking: "Verificăm dacă pozițiile încă așteaptă tiparul…",
    uploading: (c, n) => `Salvăm în istoric… ${c}/${n}. Fișierul este deja descărcat`,
    downloaded: (s, f) =>
      f === 1
        ? `PDF cu ${s} ${s === 1 ? "coală" : "coli"} descărcat`
        : `${f} fișiere PDF descărcate, în total ${s} ${s === 1 ? "coală" : "coli"}`,
    historySaved: (f) => (f === 1 ? "Salvat în istoric" : `Fișiere salvate în istoric: ${f}`),
    historyTooBig: (n) => `Nu s-a salvat în istoric (peste 80 MB): ${n}. Păstrați fișierul descărcat`,
    historyFailed: (n) => `Nu s-a salvat în istoric (eroare la încărcare): ${n}. Păstrați fișierul descărcat`,
    leftOutTitle: "Nu au intrat în PDF și așteaptă tiparul:",
    leftOut: {
      changed: "deja la tipar, gata sau modificată cât timp fereastra a fost deschisă",
      download: "fișierul nu s-a descărcat",
      unreadable: "fișierul este deteriorat sau nu este imagine",
      compose: "coala nu s-a asamblat",
    },
    pdfFailed: "PDF-ul nu s-a asamblat. Statutele nu s-au schimbat, încercați din nou",
    statusesFailed: (n) =>
      `La ${n} ${n === 1 ? "comandă" : "comenzi"} statutul nu s-a schimbat: marcați manual „Începe tiparul”, altfel se vor tipări încă o dată`,
    downloadAgain: "Dacă fișierul nu s-a descărcat, apăsați:",
    warningsTitle: "Verificați machetele înainte de tipar",
    warningsIntro: "PDF-ul nu este încă descărcat, statutele nu s-au schimbat. Aceste machete nu vor ieși așa cum arată fișierul:",
    warningTurned: (size, direction) =>
      `fișierul stă de-a curmezișul zonei de imprimare${size ? ` ${size}` : ""} — îl rotim cu 90° ${
        direction === "ccw" ? "în sens invers acelor de ceasornic" : "în sensul acelor de ceasornic"
      }. Dacă partea de sus a imaginii era în ${direction === "ccw" ? "stânga" : "dreapta"}, va ieși cu capul în jos — verificați coala`,
    warningLetterbox: (size, pct, fields) =>
      `proporțiile diferă de zona de imprimare${size ? ` ${size}` : ""} cu ${pct} % — macheta se micșorează întreagă, ${
        fields === "ends" ? "la marginile de lângă cusătură" : "sus și jos"
      } rămân câmpuri albe`,
    downloadAnyway: "Descarcă oricum",
    cancelled: "Anulat: PDF-ul nu s-a descărcat, statutele nu s-au schimbat. Corectați fișierele și asamblați din nou",
    mugProblem: (p) => {
      switch (p.code) {
        case "no_price":
          return "comandă fără preț — stabiliți mai întâi prețul";
        case "held":
          return "așteaptă un fișier nou de la client";
        case "unsupported_file":
          return `fișierul «${p.fileName}» nu este imagine (trebuie PNG sau JPG)`;
        case "no_file":
          return "nu are fișier";
        case "no_front":
          return "nu are fișier pentru față";
        case "no_back":
          return "nu are fișier pentru verso";
        case "file_count":
          return `${p.files} fișiere, ${p.quantity} căni — nu e clar câte din fiecare`;
        case "no_size":
          return "poziția nu are mărimea de imprimare — alegeți din nou cana în comandă";
        case "two_sided":
          return "imprimare pe două părți: pe desfășurata cănii nu există — asamblați coala manual";
      }
    },
    reloadFailed: "Nu s-au putut verifica statutele pe panou. Nu s-a tipărit nimic, încercați din nou",
  },
};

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
    printSizeHint: "Dimensiunea machetei pe produs. După ea atelierul asamblează colile A3. Comenzile vechi nu se schimbă.",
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
      "A3 (29,7×42 cm), 300 DPI · macheta la dimensiunea de imprimare a pernei + 0,1 cm pe fiecare latură, cu chenar de tăiere. Imaginea nu este oglindită, la fel ca pe colile de căni. Imprimați la scara 100%.",
    start: "Asamblează și trimite",
    aspectWarnings: (n) =>
      `Verifică ${n} ${n === 1 ? "machetă" : "machete"}: proporțiile diferă de dimensiunea imprimării, va rămâne spațiu alb pe margini`,
    problemsTitle: "Nu intră în coli:",
    problem: (p) => {
      switch (p.code) {
        case "no_price":
          return "comandă fără preț — stabiliți mai întâi prețul";
        case "no_size":
          return "lipsește dimensiunea imprimării — indicați-o în fișa articolului și salvați din nou comanda";
        case "too_big":
          return `dimensiunea ${p.widthCm}×${p.heightCm} cm nu încape pe A3 (maximum ${p.maxWidthCm}×${p.maxHeightCm} cm)`;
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
};

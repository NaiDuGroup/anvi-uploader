import type { AnnouncementsDictionary } from "./types";

export const announcementsRo: AnnouncementsDictionary = {
  menuLabel: "Noutăți",
  menuUnread: "Sunt noutăți",
  listTitle: "Noutăți",
  listEmpty: "Deocamdată nimic nou.",
  newBadge: "Nou",
  dismiss: "Am înțeles",
  close: "Închide",
  dateLocale: "ro-RO",
  items: {
    "library-2026-11": {
      title: "Nou: Biblioteca de machete",
      listTitle: "Biblioteca de machete",
      intro: "Machetele clienților fideli pot fi acum păstrate și folosite din nou.",
      steps: {
        save: "În comandă apăsați «În bibliotecă» lângă fișier — macheta se salvează.",
        insert: "Într-o comandă nouă apăsați «Adaugă din bibliotecă» și alegeți macheta salvată.",
        repeat: "«Repetă comanda» completează singur clientul, pozițiile și fișierele.",
      },
      note: "Fișierele comenzilor se șterg după 6 luni, iar în bibliotecă se păstrează mereu.",
      action: "Deschide biblioteca",
    },
    "file-retention-2026-12": {
      title: "Nou: fișierele comenzilor se păstrează 6 luni",
      listTitle: "Fișierele se păstrează 6 luni",
      intro: "Până acum fișierele comenzilor se ștergeau după 7 zile. Acum — după 6 luni (180 de zile).",
      steps: {
        orders:
          "Fișierele clienților din comenzi (admin, cabinet, site-ul anvi.md) se păstrează 6 luni de la încărcare. O comandă veche de până la o jumătate de an poate fi deschisă și fișierele descărcate.",
        clients: "Clienții văd și ei asta: în formularul de comandă și în politica de confidențialitate scrie acum «6 luni».",
        library:
          "Aveți nevoie de mai mult — apăsați «În bibliotecă»: acolo machetele se păstrează mereu. Fotografiile din Studio de design se păstrează acum tot mereu.",
        layouts:
          "Machetele de tipar (PDF-urile colilor) se șterg în continuare după 30 de zile — butonul «Descarcă macheta» le face din nou.",
        board: "Panoul atelierului pune actualizarea pe pauză dacă nimeni nu mișcă mouse-ul 20 de minute — mișcați mouse-ul și se actualizează imediat.",
      },
      note: "Fișierele șterse înainte de 10 decembrie nu mai pot fi recuperate.",
      action: "Deschide biblioteca",
    },
  },
};

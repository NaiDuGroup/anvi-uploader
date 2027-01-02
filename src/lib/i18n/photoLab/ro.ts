import type { PhotoLabDictionary } from "./types";

/** Romanian: «20 de poze», «1 poză», «5 poze». */
const count = (n: number, one: string, many: string): string => {
  const r = n % 100;
  return n === 1 ? `1 ${one}` : `${n} ${n !== 0 && (r === 0 || r >= 20) ? "de " : ""}${many}`;
};
const photos = (n: number) => count(n, "poză", "poze");
const orders = (n: number) => count(n, "comandă", "comenzi");

export const photoLabRo: PhotoLabDictionary = {
  replaceHint: "Fotografia nu a plecat încă la laborator. Mărimea, hârtia, cantitatea și prețul rămân. Fișierul vechi merge în arhivă.",
  replaceDone: "Fotografia a fost înlocuită. La laborator pleacă cea nouă.",
  replaceSent: "Fotografia a fost deja trimisă la laborator și nu mai poate fi înlocuită aici.",
  replacePhotoOnly: "Laboratorul are nevoie de o fotografie: JPG, PNG, HEIC sau TIFF cu o singură pagină.",
  nav: "Laborator",
  waiting: "Așteptăm laboratorul",
  place: { workshop: "Atelier", lab: "Laborator", studio: "Studio" },
  notHanded: "nepredat",
  queued: "așteaptă trimiterea",
  sending: "se trimite",
  problem: "problemă cu fișierul",
  atLab: "la tipar",
  until: (day) => `până la ${day}`,
  received: "primit",
  studioOpen: "nu e gata",
  studioDone: "gata",
  workshopWaiting: "așteaptă",
  workshopPrinting: "se tipărește",
  workshopDone: "gata",
  workshopNotSent: "nepredat",
  photos,
  boardNote: (n) => `încă ${photos(n)} la laborator`,
  boardNoteTitle: "Aceste poze le tipărește laboratorul. Atelierul nu are nimic de făcut cu ele.",

  startWork: "Dă în lucru",
  startWorkHint: "Pozițiile atelierului merg la atelier, pozele intră în coada laboratorului",
  makeAt: (place) => `Se face: ${place}`,
  markStudioDone: "Gata, făcut în studio",
  markStudioOpen: "Înapoi: încă nu e gata",
  finishTitle: "Ce hârtie?",
  finishText: "În comandă nu scrie dacă hârtia e lucioasă sau mată. Laboratorul trebuie să știe.",
  glossy: "Lucioasă",
  matte: "Mată",
  linesAtLab: (l) => `Comanda nu e gata: pozele nu s-au întors de la laborator (${l.join(", ")}). Marcați-le ca primite pe pagina «Laborator».`,

  filter: "Laborator",
  filterAll: "Laborator: toate",
  filterNotHanded: "Poze nepredate",
  filterQueued: "Așteaptă trimiterea",
  filterAtLab: "La laborator",
  filterWaiting: "Așteptăm doar laboratorul",

  title: "Laborator",
  intro: "Pozele pe care le tipărește laboratorul. E-mailul pleacă doar când apăsați «Trimite».",
  loadFailed: "Pagina nu s-a încărcat",
  retryLoad: "Încearcă din nou",
  queueTitle: "De trimis",
  queueEmpty: "Nu e nimic de trimis. Pozele apar aici când comanda e dată în lucru.",
  noEmail: "Adresa laboratorului nu e completată, nu se poate trimite.",
  openSettings: "Deschide setările",
  cutoffNow: "Laboratorul primește fișiere până la 17:10. Trimiteți acum, ca pozele să fie gata mâine.",
  cutoffPassed: "Primirea de azi s-a încheiat la 17:10. Aceste poze merg în lotul următor.",
  bannerNow: (o, p) => `Netrimise la laborator: ${photos(p)}, ${orders(o)}. Fișierele se primesc până la 17:10.`,
  open: "Deschide",
  selectOrder: (n) => `Trimite poziția ${n}`,
  selectAll: "Selectează toate",
  byFormat: "Pe formate",
  byOrder: "Pe comenzi",
  ordersCount: orders,
  blockedTitle: "Nu se pot trimite",
  block: {
    no_files: "Fără fișiere",
    unknown_format: "Format necunoscut",
    unknown_paper: "Hârtia nu e indicată: lucioasă sau mată",
    external_link: "Link în loc de fișier",
    bad_copies: "Număr greșit de copii",
    file_missing: "Fișierul lipsește din stocare",
    not_convertible: "Fișierul nu se deschide ca poză, nu se poate face JPG",
  },
  blockFix: "Înlocuiți fișierul în comandă și poziția intră din nou în coadă.",
  chooseFinish: "Alege hârtia",
  toWorkshop: "Înapoi la atelier",
  total: "Total",
  send: (n) => `Trimite: ${photos(n)}`,
  confirmSendTitle: "Trimitem la laborator?",
  confirmSendText: (p) => `${photos(p.photos)}, ${orders(p.orders)}. E-mailul cu linkul arhivei pleacă la ${p.email}.`,
  confirmSend: "Trimite",
  cancel: "Anulează",
  close: "Închide",

  otherTitle: "În afara loturilor",
  otherHint: "Poze care încă nu sunt date în lucru sau au fost trimise manual la laborator.",
  stateByHand: "La laborator, trimis manual",
  stateNotHanded: "Nepredat",
  stateIssue: "Comanda are o problemă",
  toQueue: "În coadă",
  alreadyThere: "Deja la laborator",
  receive: "Primit",

  shipmentsTitle: "Loturi",
  shipmentsEmpty: "Încă nu sunt loturi",
  building: "Pregătim arhiva",
  buildingHint: "E-mailul pleacă singur când arhiva e gata. Pagina se poate închide.",
  failed: "Netrimis",
  sentAt: (when, who) => `Trimis ${when}, ${who}`,
  expected: "Așteptăm",
  changeDate: "Schimbă data",
  save: "Salvează",
  emailSent: (to) => `E-mail trimis la ${to}`,
  emailLogged: (to) => `E-mailul nu e conectat: mesajul către ${to} a fost doar scris în jurnal`,
  emailCopies: (l) => `Copie: ${l}`,
  emailFailed: "E-mailul nu a plecat",
  linkUntil: (day) => `Linkul merge până la ${day}`,
  linkExpired: "Linkul a expirat",
  download: "Descarcă arhiva",
  resendEmail: "Trimite e-mailul din nou",
  retry: "Încearcă din nou",
  receiveAll: "Totul primit",
  receiveLine: "Primit",
  requeue: "Trimite din nou",
  requeueHint: "Poziția intră din nou în coadă și pleacă cu lotul următor",
  allReceived: "Totul e primit",
  filesInArchive: (n, size) => `${count(n, "fișier", "fișiere")}, ${size}`,
  lineStatus: {
    SENT: "la laborator",
    RECEIVED: "primit",
    PENDING: "se pregătește",
    BLOCKED: "nu a intrat, problemă cu fișierul",
    RETURNED: "s-a întors în coadă",
    REQUEUED: "se trimite din nou",
  },
  warning: {
    changed: "Comanda a fost modificată după trimitere. Laboratorul are fișierele vechi.",
    deleted: "Poziția a fost ștearsă din comandă după trimitere. Anunțați laboratorul.",
    order_trashed: "Comanda a fost ștearsă sau anulată după trimitere. Anunțați laboratorul.",
    issue: "Comanda are o problemă marcată.",
    requeued: "Poziția e din nou în coadă.",
  },
  failReason: (code) => {
    switch (code) {
      case "email_failed":
        return "E-mailul nu a plecat. Pozele au rămas în coadă.";
      case "email_unknown":
        return "Legătura s-a întrerupt în timpul trimiterii. Poate că e-mailul a plecat. Verificați cu laboratorul, apoi apăsați «Încearcă din nou».";
      case "no_email_settings":
        return "Adresa laboratorului nu e completată. Pozele au rămas în coadă.";
      case "no_lines":
        return "Nu e nimic de trimis: toate pozițiile au probleme cu fișierele.";
      case "too_slow":
        return "Arhiva nu s-a terminat la timp. Trimiteți mai puține comenzi odată.";
      case "too_big":
        return "Arhiva e prea mare. Trimiteți mai puține comenzi odată.";
      default:
        return "Arhiva nu s-a făcut. Pozele au rămas în coadă.";
    }
  },
  confirmReceiveTitle: "Pozele au fost primite?",
  confirmReceiveText: (n) => `Marcăm ca primite: ${photos(n)}.`,
  confirmReady: (o) => `Devin «Gata în studio»: ${o}.`,
  confirmNotify: (o) => `Clientul primește e-mailul «comanda e gata»: ${o}.`,
  confirmStillWait: (o) => `Încă nu sunt gata, așteaptă alte poziții: ${o}.`,
  confirmReceive: "Primit",
  error: (code) => {
    switch (code) {
      case "changed":
        return "Coada s-a schimbat cât pagina era deschisă. Verificați și apăsați din nou.";
      case "no_email_settings":
        return "Adresa laboratorului nu e completată.";
      case "nothing_to_send":
        return "Nu e nimic de trimis.";
      case "lines_blocked":
        return "O poziție nu se poate trimite. Verificați lista.";
      case "archive_gone":
        return "Arhiva a fost ștearsă din stocare. Trimiteți pozițiile din nou.";
      case "email_failed":
        return "E-mailul nu a plecat. Încercați din nou.";
      case "price_required":
        return "Întâi stabiliți prețul comenzii.";
      case "line_started":
        return "Prea târziu: poziția e deja la tipar.";
      case "nothing_to_hand_over":
        return "Totul e deja predat.";
      case "order_closed":
        return "Comanda e deja gata sau livrată.";
      case "wrong_state":
        return "Starea s-a schimbat deja. Reîncărcați pagina.";
      default:
        return "Nu a mers. Încercați din nou.";
    }
  },

  settingsTitle: "Laborator foto",
  settingsHint: "Aici pleacă e-mailul cu linkul arhivei. Cât timp adresa e goală, pozele nu se pot trimite.",
  settingsEmail: "E-mailul laboratorului",
  settingsCopies: "Copie a e-mailului",
  settingsCopiesHint: (n) => `Opțional. Până la ${n} adrese, separate prin virgulă. Laboratorul nu le vede.`,
  settingsBadCopy: (v) => `Verificați adresa pentru copie: ${v}`,
  settingsTooManyCopies: (n) => `Cel mult ${n} adrese pentru copie.`,
  settingsSubject: "Subiectul e-mailului",
  settingsSubjectHint: "La subiect se adaugă numele dosarului, de exemplu «Peciati 30.12».",
  settingsMessage: "Textul e-mailului",
  settingsMessageHint: "Lista formatelor, cantitățile și linkul se adaugă singure.",
  settingsSaved: "Salvat",
  settingsBadEmail: "Verificați adresa de e-mail.",

  historyPlace: (line, from, to) => `a schimbat unde se face poziția ${line}: ${from} → ${to}`,
  historyQueued: (line) => `a pus din nou poziția ${line} în coada laboratorului`,
  historySent: (line) => `a trimis poziția ${line} la laborator`,
  historySentByHand: (line) => `a marcat că poziția ${line} e deja la laborator`,
  historyReceived: (line) => `a primit poziția ${line} de la laborator`,
  historyStudio: (line, done) => (done ? `a marcat că poziția ${line} e gata în studio` : `a întors poziția ${line} în lucru`),
};

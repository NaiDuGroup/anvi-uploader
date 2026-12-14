import type { Locale, TranslationDictionary } from "@/lib/i18n";

/**
 * The shared texts as the walk-in pages (`WalkInConstructor`) say them. In
 * Romanian the constructor says «tu», the older forms and the cabinet «voi»:
 * their own texts stay as they are. The wishes field is called by its name.
 */
export function walkInText(t: TranslationDictionary, locale: Locale): TranslationDictionary {
  const hint = (mug: string, notebook: string, pen: string) => ({ mug: { ...t.mug, mugProductOtherHint: mug }, notebook: { ...t.notebook, notebookProductOtherHint: notebook }, pen: { ...t.pen, penProductOtherHint: pen } });
  if (locale === "ru") return { ...t, ...hint("Если её нет в списке, опишите в пожеланиях.", "Если его нет в списке, опишите в пожеланиях.", "Если её нет в списке, опишите в пожеланиях.") };
  if (locale === "en") return { ...t, ...hint("Not in the list? Describe it in the wishes.", "Not in the list? Describe it in the wishes.", "Not in the list? Describe it in the wishes.") };
  const own = hint("Dacă nu e în listă, descrie-o la dorințe.", "Dacă nu e în listă, descrie-l la dorințe.", "Dacă nu e în listă, descrie-l la dorințe.");
  return {
    ...t,
    ...own,
    // The models are called «carnet».
    notebook: { ...own.notebook, productNotebook: "Carnet" },
    upload: { ...t.upload, phoneError: "Scrie numărul de telefon: 8–15 cifre", dataNotice: "Avem grijă de datele tale: fișierele comenzii se șterg automat la 6 luni de la încărcare." },
    orderSend: {
      ...t.orderSend,
      lost: "Conexiunea s-a întrerupt și răspunsul nu a ajuns. Comanda poate fi deja creată. Nu schimba nimic și apasă butonul încă o dată: a doua comandă nu va apărea.",
      offline: "Nu există conexiune cu serverul. Verifică internetul și încearcă din nou.",
      signedOut: "Sesiunea din cabinet s-a încheiat. Intră din nou și verifică lista comenzilor: comanda poate fi deja creată.",
      conflict: "Comanda poate fi deja creată. Dacă erai în cabinetul personal, intră din nou și verifică lista comenzilor. Dacă nu ai cabinet, sună la studio.",
    },
    success: {
      ...t.success,
      message: "Am primit comanda ta și o pregătim.",
      copyLink: "Copiază linkul de urmărire",
      viewStatus: "Vezi starea comenzii",
      contact: {
        ...t.success.contact,
        title: "Ai o întrebare despre comandă? Scrie-ne",
        copiedHint: "Textul cu numărul comenzii a fost copiat — lipește-l în mesaj",
        copyFailed: "Nu s-a putut copia — scrie numărul comenzii în mesaj",
        closedBody: (when) => `Te contactăm ${when}, în orele de lucru.`,
        closedBodyNoHours: "Te contactăm în orele de lucru.",
      },
    },
    privacy: { ...t.privacy, successReminder: "Fișierele tale se șterg automat după 6 luni." },
  };
}

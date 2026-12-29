import type { DebtWriteOffDictionary } from "./types";

export const debtWriteOffRo: DebtWriteOffDictionary = {
  action: "Anulează soldul",
  paidOpen: (paid, open) => `achitat ${paid} · rămas ${open}`,
  overLimit: (limit) => `se poate anula cel mult ${limit}`,
  title: "Anulează soldul",
  description: (document, amount) =>
    `Factura ${document}: soldul de ${amount} nu va mai fi considerat datorie. Nu este o plată — nu intră în bancă și venituri. Se poate revoca.`,
  reasonLabel: "Motiv",
  reasonPlaceholder: "De ex.: sold mic, nu îl recuperăm",
  confirm: "Anulează",
  cancel: "Renunță",
  done: (amount) => `Soldul de ${amount} a fost anulat`,
  note: (amount, reason, date) => ["Anulat " + amount, reason, date].filter(Boolean).join(" · "),
  undo: "Revocă",
  undoTitle: "Revoci anularea?",
  undoDescription: (document, amount) => `Soldul de ${amount} pe factura ${document} devine din nou datorie.`,
  undoConfirm: "Revocă anularea",
  undone: "Anularea a fost revocată",
  writtenOffHeading: "Solduri anulate",
  failed: "Nu s-a putut salva",
  errors: {
    not_found: "Factura nu a fost găsită",
    not_receivable: "Factura nu intră în datorii",
    no_total: "Factura nu are sumă",
    receipt_settled: "Factura este deja închisă cu bon",
    already_written_off: "Soldul este deja anulat",
    nothing_open: "Pe factură nu a rămas nimic",
    over_limit: "Soldul este prea mare pentru anulare",
    reason_required: "Scrieți motivul",
    not_written_off: "Anularea nu mai există",
  },
};

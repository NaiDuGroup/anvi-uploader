import type { DebtWriteOffDictionary } from "./types";

export const debtWriteOffRo: DebtWriteOffDictionary = {
  action: "Închide soldul",
  paidOpen: (paid, open) => `achitat ${paid} · rămas ${open}`,
  overLimit: (limit) => `se poate închide cel mult ${limit}`,
  title: "Închide soldul",
  description: (document, amount, kind) =>
    kind === "cash_pko"
      ? `Factura ${document}: soldul de ${amount} se închide prin casă cu dispoziție de încasare (PKO) — contează ca plată în numerar azi. Se poate revoca.`
      : `Factura ${document}: soldul de ${amount} se anulează fără bani — nu mai este datorie, nu intră în încasări și venituri. Se poate revoca.`,
  noMoneyToggle: "Anulează fără bani",
  cashToggle: "Închide prin casă (PKO)",
  reasonLabel: "Motiv",
  reasonPlaceholder: (kind) => (kind === "cash_pko" ? "De ex.: PKO nr. 12, sold mic" : "De ex.: sold mic, nu îl recuperăm"),
  confirm: (kind) => (kind === "cash_pko" ? "Închide prin casă (PKO)" : "Anulează"),
  cancel: "Renunță",
  done: (amount, kind) => (kind === "cash_pko" ? `Soldul de ${amount} a fost închis prin casă (PKO)` : `Soldul de ${amount} a fost anulat`),
  note: (amount, reason, date, kind) =>
    [(kind === "cash_pko" ? "Închis prin casă (PKO) " : "Anulat ") + amount, reason, date].filter(Boolean).join(" · "),
  undo: "Revocă",
  undoTitle: "Revoci închiderea soldului?",
  undoDescription: (document, amount) => `Soldul de ${amount} pe factura ${document} devine din nou datorie.`,
  undoConfirm: "Revocă închiderea",
  undone: "Închiderea soldului a fost revocată",
  writtenOffHeading: "Solduri închise",
  failed: "Nu s-a putut salva",
  errors: {
    not_found: "Factura nu a fost găsită",
    not_receivable: "Factura nu intră în datorii",
    no_total: "Factura nu are sumă",
    receipt_settled: "Factura este deja închisă cu bon",
    already_written_off: "Soldul este deja închis",
    nothing_open: "Pe factură nu a rămas nimic",
    over_limit: "Soldul este prea mare pentru a fi închis așa",
    reason_required: "Scrieți motivul",
    invalid_kind: "Mod de închidere necunoscut",
    not_written_off: "Închiderea nu mai există",
  },
};

import type { DebtWriteOffDictionary } from "./types";

export const debtWriteOffRu: DebtWriteOffDictionary = {
  action: "Закрыть остаток",
  paidOpen: (paid, open) => `оплачено ${paid} · осталось ${open}`,
  overLimit: (limit) => `закрыть можно не больше ${limit}`,
  title: "Закрыть остаток",
  description: (document, amount, kind) =>
    kind === "cash_pko"
      ? `Фактура ${document}: остаток ${amount} закрывается через кассу приходным кассовым ордером (ПКО) — считается оплатой наличными сегодня. Можно отменить.`
      : `Фактура ${document}: остаток ${amount} списывается без денег — больше не долг, в оплаты и доходы не попадёт. Можно отменить.`,
  noMoneyToggle: "Списать без денег",
  cashToggle: "Закрыть через кассу (ПКО)",
  reasonLabel: "Причина",
  reasonPlaceholder: (kind) => (kind === "cash_pko" ? "Например: ПКО № 12, мелкий остаток" : "Например: мелкий остаток, не взыскиваем"),
  confirm: (kind) => (kind === "cash_pko" ? "Закрыть через кассу (ПКО)" : "Списать"),
  cancel: "Отмена",
  done: (amount, kind) => (kind === "cash_pko" ? `Остаток ${amount} закрыт через кассу (ПКО)` : `Остаток ${amount} списан`),
  note: (amount, reason, date, kind) =>
    [(kind === "cash_pko" ? "Закрыто через кассу (ПКО) " : "Списано ") + amount, reason, date].filter(Boolean).join(" · "),
  undo: "Отменить",
  undoTitle: "Отменить закрытие остатка?",
  undoDescription: (document, amount) => `Остаток ${amount} по фактуре ${document} снова станет долгом.`,
  undoConfirm: "Отменить закрытие",
  undone: "Закрытие остатка отменено",
  writtenOffHeading: "Закрытые остатки",
  failed: "Не удалось сохранить",
  errors: {
    not_found: "Фактура не найдена",
    not_receivable: "Эта фактура не считается в долгах",
    no_total: "У фактуры нет суммы",
    receipt_settled: "Фактура уже закрыта чеком",
    already_written_off: "Остаток уже закрыт",
    nothing_open: "По фактуре ничего не осталось",
    over_limit: "Остаток слишком большой, чтобы так закрыть",
    reason_required: "Напишите причину",
    invalid_kind: "Неизвестный способ закрытия",
    not_written_off: "Закрытия уже нет",
  },
};

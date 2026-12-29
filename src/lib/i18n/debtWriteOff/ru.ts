import type { DebtWriteOffDictionary } from "./types";

export const debtWriteOffRu: DebtWriteOffDictionary = {
  action: "Списать остаток",
  paidOpen: (paid, open) => `оплачено ${paid} · осталось ${open}`,
  overLimit: (limit) => `списать можно не больше ${limit}`,
  title: "Списать остаток",
  description: (document, amount) =>
    `Фактура ${document}: остаток ${amount} больше не будет считаться долгом. Это не оплата — в банк и доходы не попадёт. Можно отменить.`,
  reasonLabel: "Причина",
  reasonPlaceholder: "Например: мелкий остаток, не взыскиваем",
  confirm: "Списать",
  cancel: "Отмена",
  done: (amount) => `Остаток ${amount} списан`,
  note: (amount, reason, date) => ["Списано " + amount, reason, date].filter(Boolean).join(" · "),
  undo: "Отменить",
  undoTitle: "Отменить списание?",
  undoDescription: (document, amount) => `Остаток ${amount} по фактуре ${document} снова станет долгом.`,
  undoConfirm: "Отменить списание",
  undone: "Списание отменено",
  writtenOffHeading: "Списанные остатки",
  failed: "Не удалось сохранить",
  errors: {
    not_found: "Фактура не найдена",
    not_receivable: "Эта фактура не считается в долгах",
    no_total: "У фактуры нет суммы",
    receipt_settled: "Фактура уже закрыта чеком",
    already_written_off: "Остаток уже списан",
    nothing_open: "По фактуре ничего не осталось",
    over_limit: "Остаток слишком большой для списания",
    reason_required: "Напишите причину",
    not_written_off: "Списания уже нет",
  },
};

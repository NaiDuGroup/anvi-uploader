import { countRu } from "@/lib/settlements/plural";
import type { PostcardPackBoardDictionary } from "./types";

const designs = (n: number): string => countRu(n, "макет", "макета", "макетов");

export const postcardPackBoardRu: PostcardPackBoardDictionary = {
  summary: (d, sets, pieces, sheets) =>
    [
      `Пакет: ${designs(d)}`,
      sets > 1 ? countRu(sets, "набор", "набора", "наборов") : null,
      `${pieces} шт`,
      sheets != null ? countRu(sheets, "лист", "листа", "листов") : null,
    ]
      .filter(Boolean)
      .join(" · "),
  setsMixed: "Наборы вместе на листах",
  setsSeparate: "Каждый набор на своих листах",
  sheetOf: (from, to, total) => (from === to ? `Лист ${from} из ${total}` : `Листы ${from}–${to} из ${total}`),
  mixedSheet: "разные наборы",
  prevSheet: "Предыдущий лист",
  nextSheet: "Следующий лист",
  front: "Лицо",
  back: "Оборот",
  backTitle: "Оборот каждой карточки показан на месте её лица",
  noSet: "Без набора",
  setLine: (d, pieces, sheets) => [designs(d), `${pieces} шт`, sheets ? `листы ${sheets}` : null].filter(Boolean).join(" · "),
  copies: (n) => `× ${n}`,
  noBack: "без оборота",
  fileGone: "файла нет",
  showAll: (d) => `Показать все: ${designs(d)}`,
  collapse: "Свернуть",
  download: "Скачать макет",
  downloadTitle: "PDF для Ricoh: все листы пакета по порядку, у каждой карточки свой оборот",
  building: "Собираем…",
  buildingPart: (part) => `Собираем файл ${part}…`,
  resume: (sheet) => `Продолжить с листа ${sheet}`,
  printOnce: (n) => (n === 1 ? "В файле 1 лист — печатать 1 раз" : `В файле уже все ${countRu(n, "лист", "листа", "листов")} — печатать 1 раз`),
  partsDone: (files, n) => `В ${files} файлах уже все ${countRu(n, "лист", "листа", "листов")} — каждый файл печатать 1 раз, по порядку`,
  failed: "Не удалось собрать макет. Попробуйте ещё раз",
  noFile: "У позиции нет файлов",
  duplexHint: "Двусторонняя печать: переворот по длинному краю листа. Сначала проверьте один лист",
  guillotineOnly: "Пакет режется на гильотине. Purcell, «Стык в стык» и «Общий макет» для него пока не работают",
  notInGang: (n) => `Пакеты карточек здесь не показаны (${n}): у каждого свой файл «Скачать макет»`,
};

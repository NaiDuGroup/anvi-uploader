import { isPostcardCalendar } from "@/lib/postcard/postcardPack";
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
  assembly: (b) => {
    const [min, max] = b.leaves;
    const leaves = min === max ? countRu(max, "лист", "листа", "листов") : `${min}–${countRu(max, "лист", "листа", "листов")}`;
    return [
      `${isPostcardCalendar(b) ? "Календарь" : "Блок"}: ${b.titles > 1 ? `${countRu(b.titles, "вид", "вида", "видов")} по ` : ""}${b.books} шт × ${leaves}`,
      b.binding === "spiral" ? (b.edge === "top" ? "пружина сверху" : "пружина слева") : "без пружины",
    ].join(", ");
  },
  assemblySteps: (b, perSheet) =>
    [
      "Файл печатать 1 раз. Лист 1 сверху, лицом вверх; листы не перекладывать",
      b.titles > 1 ? "Каждый набор — своя стопка: резать и складывать отдельно" : null,
      perSheet > 1
        ? "Резать стопками, листы не перекладывать. Потом положить стопки одна на другую по номерам на схеме: 1 сверху, под ней 2 и дальше. Стопка 1 — та, где сверху первая страница. Если режете в несколько заходов, сначала соберите целиком стопку 1"
        : "Резать стопками по порядку: страницы уже подобраны",
      b.binding === "spiral" ? `Разделить по одной книжке. Пружина ${b.edge === "top" ? "сверху" : "слева"}` : "Разделить по одной книжке. Без пружины",
    ].filter((s): s is string => s != null),
  pile: (n) => `Стопка ${n}`,
  setsMixed: "Наборы вместе на листах",
  setsSeparate: "Каждый набор на своих листах",
  sheetOf: (from, to, total) => (from === to ? `Лист ${from} из ${total}` : `Листы ${from}–${to} из ${total}`),
  mixedSheet: "разные наборы",
  prevSheet: "Предыдущий лист",
  nextSheet: "Следующий лист",
  front: "Лицо",
  back: "Оборот",
  backTitle: "Оборот каждой карточки показан на месте её лица, повёрнут так, как напечатается",
  exactSizeChip: "Точный размер 1:1",
  exactSizeTitle: "Картинка не ужата, за линией реза продолжен цвет края. Печатать в масштабе 100 %",
  headUpChip: "Оборот как в книге",
  headUpTitle: "Верх оборота там же, где верх лица",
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
  printOnce: (n) => `Все копии уже в макете: каждый скачанный файл печатать 1 раз (всего ${countRu(n, "лист", "листа", "листов")})`,
  partsDone: (files, n) => `В ${files} файлах уже все ${countRu(n, "лист", "листа", "листов")} — каждый файл печатать 1 раз, по порядку`,
  failed: "Не удалось собрать макет. Попробуйте ещё раз",
  noFile: "У позиции нет файлов",
  duplexHint: "Двусторонняя печать: переворот по длинному краю листа. Сначала проверьте один лист",
  guillotineOnly: "Пакет режется на гильотине. Purcell, «Стык в стык» и «Общий макет» для него пока не работают",
  notInGang: (n) => `Пакеты карточек здесь не показаны (${n}): у каждого свой файл «Скачать макет»`,
};

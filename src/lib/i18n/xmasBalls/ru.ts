import { FLAT_SHEET_SIZES } from "@/lib/sublimation/flatSheet";
import type { PuzzlesDictionary } from "@/lib/i18n/puzzles/types";

function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const h = n % 100;
  if (d === 1 && h !== 11) return one;
  return d >= 2 && d <= 4 && (h < 10 || h >= 20) ? few : many;
}

const prints = (n: number): string => `${n} ${plural(n, "принт", "принта", "принтов")}`;
const cm = (s: { widthCm: number; heightCm: number }): string =>
  `${s.widthCm.toLocaleString("ru", { maximumFractionDigits: 2 })} × ${s.heightCm.toLocaleString("ru", { maximumFractionDigits: 2 })} см`;

/** Christmas photo balls: the same texts as puzzles, said about the ball's round insert. */
export const xmasBallsRu: PuzzlesDictionary = {
  stock: {
    title: "Ёлочный шар: вставка и лист",
    blankSize: "Размер вставки",
    bleed: "Вылет с каждой стороны",
    bleedUnit: "мм",
    fileSize: (size) => `Файл для печати: ${size}`,
    fileSizeMissing: "Укажите размер вставки и вылет: из них получится размер файла.",
    sheet: "Лист",
    sheetHint: "Цех печатает файл в натуральную величину, без обводки и линий реза: вставка круглая, квадрат печатается целиком.",
    sheetTooSmall: (sheet) => `Файл не помещается на лист ${sheet}`,
    dealerPending: "Дилерской цены нет: заказ дилера будет ждать вашей цены.",
  },
  sizes: (blank, file) => (blank ? `вставка ${blank}, файл ${file}` : `файл ${file}`),
  artwork: {
    ratioOff: (file) => `Картинка не квадратная (файл ${file}): по краям останутся белые поля`,
    cropped: (file, pct) => `Картинка не совсем квадратная (файл ${file}): растянем на весь файл, по краям обрежется ${pct} %`,
    lowRes: (dpi, size) => `Мало пикселей: ${dpi} dpi при печати ${size} — выйдет размыто (нужно от 150, лучше 300)`,
    turned: "Картинка лежит боком — повёрнуто",
  },
  sheets: {
    cta: (n) => (n === 0 ? "Ёлочные шары: листы" : `Ёлочные шары · ${prints(n)}`),
    nothing: "Нет ёлочных шаров в статусе «Отправлен в цех»",
    title: "Ёлочные шары: собрать листы и отправить в печать",
    fresh: (n, o) => `Готово к печати: ${prints(n)} из ${o} ${o % 10 === 1 && o % 100 !== 11 ? "заказа" : "заказов"}`,
    skipped: (n) => `Уже печатаются / готовы: ${prints(n)} — пропустим`,
    sheetCount: (counts) => {
      const parts = (Object.keys(counts) as (keyof typeof counts)[])
        .filter((f) => (counts[f] ?? 0) > 0)
        .map((f) => `${counts[f]} ${plural(counts[f]!, "лист", "листа", "листов")} ${FLAT_SHEET_SIZES[f].label}`);
      return `Будет собрано: 1 PDF · ${parts.join(" + ") || "0 листов"}`;
    },
    geometryHint:
      "Файл шара (вставка Ø 50 мм + 2 мм вылета с каждой стороны = 54 × 54 мм) в натуральную величину, 300 DPI, без обводки и линий реза. Квадраты по несколько на лист A4. Не зеркалится, как и листы кружек. Печатать в масштабе 100%. Пресс: 180 °C, 45–60 с.",
    aspectWarnings: (n) =>
      `Проверьте ${n} ${plural(n, "файл", "файла", "файлов")}: картинка не квадратная — обрежется край или останутся белые поля`,
    problemsTitle: "Не войдут в листы:",
    qualityTitle: "Проверьте картинки:",
    problem: (p) => {
      switch (p.code) {
        case "no_price":
          return "заказ без цены — сначала назначьте цену";
        case "held":
          return "ждёт новый файл от клиента";
        case "unsupported_file":
          return `файл «${p.fileName}» — не картинка (нужен PNG или JPG)`;
        case "no_file":
          return "нет файла";
        case "no_front":
          return "нет файла для лица";
        case "no_back":
          return "нет файла для оборота";
        case "file_count":
          return `файлов ${p.files}, шаров ${p.quantity} — непонятно, сколько печатать каждого`;
        case "no_size":
          return "у позиции нет размера файла — выберите шар в заказе заново";
        case "too_big":
          return `файл ${cm(p.size)} не помещается на лист ${FLAT_SHEET_SIZES[p.sheet].label} — выберите лист побольше на карточке товара`;
      }
    },
    historyListTitle: "История листов ёлочных шаров",
    historyTab: "Ёлочные шары",
    historyHint: "Листы для ёлочных шаров собираются на доске цеха, в разделе «Сублимация». Здесь — готовые файлы.",
  },
};

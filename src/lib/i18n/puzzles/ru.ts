import { FLAT_SHEET_SIZES } from "@/lib/sublimation/flatSheet";
import type { PuzzlesDictionary } from "./types";

function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const h = n % 100;
  if (d === 1 && h !== 11) return one;
  return d >= 2 && d <= 4 && (h < 10 || h >= 20) ? few : many;
}

const prints = (n: number): string => `${n} ${plural(n, "принт", "принта", "принтов")}`;
const cm = (s: { widthCm: number; heightCm: number }): string =>
  `${s.widthCm.toLocaleString("ru", { maximumFractionDigits: 2 })} × ${s.heightCm.toLocaleString("ru", { maximumFractionDigits: 2 })} см`;

export const puzzlesRu: PuzzlesDictionary = {
  stock: {
    title: "Пазл: размер и лист",
    blankSize: "Размер пазла",
    bleed: "Вылет с каждой стороны",
    bleedUnit: "мм",
    fileSize: (size) => `Файл для печати: ${size}`,
    fileSizeMissing: "Укажите размер пазла и вылет: из них получится размер файла.",
    sheet: "Лист",
    sheetHint: "Цех печатает файл в натуральную величину. Если файл не помещается на A3, выберите A3+.",
    sheetTooSmall: (sheet) => `Файл не помещается на лист ${sheet}`,
    dealerPending: "Дилерской цены нет: заказ дилера будет ждать вашей цены.",
  },
  sizes: (blank, file) => (blank ? `пазл ${blank}, файл ${file}` : `файл ${file}`),
  artwork: {
    ratioOff: (file) => `Пропорции файла не как у пазла (файл ${file}): по краям останутся белые поля`,
    cropped: (file, pct) => `Пропорции файла не как у пазла (файл ${file}): картинку растянут на весь пазл, по краям обрежется ${pct} %`,
    lowRes: (dpi, size) => `Мало пикселей: ${dpi} dpi при печати ${size} — выйдет размыто (нужно от 150, лучше 300)`,
    turned: "Картинка лежит боком — повёрнуто, на пазле встанет по размеру файла",
  },
  sheets: {
    cta: (n) => (n === 0 ? "Пазлы: листы" : `Пазлы · ${prints(n)}`),
    nothing: "Нет пазлов в статусе «Отправлен в цех»",
    title: "Пазлы: собрать листы и отправить в печать",
    fresh: (n, o) => `Готово к печати: ${prints(n)} из ${o} ${o % 10 === 1 && o % 100 !== 11 ? "заказа" : "заказов"}`,
    skipped: (n) => `Уже печатаются / готовы: ${prints(n)} — пропустим`,
    sheetCount: (counts) => {
      const parts = (Object.keys(counts) as (keyof typeof counts)[])
        .filter((f) => (counts[f] ?? 0) > 0)
        .map((f) => `${counts[f]} ${plural(counts[f]!, "лист", "листа", "листов")} ${FLAT_SHEET_SIZES[f].label}`);
      return `Будет собрано: 1 PDF · ${parts.join(" + ") || "0 листов"}`;
    },
    geometryHint:
      "Файл пазла (пазл + вылеты) в натуральную величину, 300 DPI, без рамки и линий реза: вылет и есть поле. Мелкие пазлы — по несколько на лист, если так помещается больше — боком. Не зеркалится, как и листы кружек. Печатать в масштабе 100%.",
    aspectWarnings: (n) =>
      `Проверьте ${n} ${plural(n, "файл", "файла", "файлов")}: пропорции не как у пазла — обрежется край или останутся белые поля`,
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
          return `файлов ${p.files}, пазлов ${p.quantity} — непонятно, сколько печатать каждого`;
        case "no_size":
          return "у позиции нет размера файла — выберите пазл в заказе заново";
        case "too_big":
          return `файл ${cm(p.size)} не помещается на лист ${FLAT_SHEET_SIZES[p.sheet].label} — выберите лист побольше на карточке товара`;
      }
    },
    historyListTitle: "История листов пазлов",
    historyTab: "Пазлы",
    historyHint: "Листы для пазлов собираются на доске цеха, в разделе «Сублимация». Здесь — готовые файлы.",
  },
};

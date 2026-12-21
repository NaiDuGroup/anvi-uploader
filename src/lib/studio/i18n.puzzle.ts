import type { ShopLang } from "@/lib/storefront/i18n";
import { defineStudioStrings, type StudioT } from "./i18n";

/** Strings of the photo puzzle in the Studio: the format, lying or upright, the edge that is cut, the drawn puzzle. */
export const studioPuzzleT = defineStudioStrings({
  ro: {
    size: "Formatul",
    sizeNote: "Designul se așază din nou pe formatul ales.",
    heartCut: "Ce e în afara inimii se taie",
    heartNote: "Puzzle-ul e o inimă: tot ce e în afara liniei roșii se taie și nu se vede. Pune fețele și textele în inima albastră.",
    heartNoteQuick: "Puzzle-ul e o inimă: tot ce e în afara inimii se taie și nu se vede. Ține fețele și textele spre mijloc, departe de marginea inimii.",
    heartCaption: "Inima se taie din acest fișier: ce e în afara ei nu ajunge pe puzzle.",
    format: "Așezarea",
    wide: "Orizontal",
    tall: "Vertical",
    formatNote: "Alege după fotografie. Puzzle-ul e același, doar se întoarce.",
    ownFile: "O fotografie sau un design gata, pe tot puzzle-ul",
    edgeNote: "Câte {mm} mm de la fiecare margine a imaginii trec peste muchia puzzle-ului și nu se văd: nu pune fețele și textele chiar la margine.",
    onPuzzle: "Pe puzzle",
    printFile: "Fișierul de tipar",
    flatCaption: "Fișierul de tipar {w} × {h} cm: puzzle-ul {bw} × {bh} cm și câte {mm} mm de margine pe fiecare parte.",
    approx: "Imaginea e aproximativă: liniile pieselor arată doar cum se taie puzzle-ul.",
    alt: "Puzzle-ul cu designul tău",
  },
  ru: {
    size: "Формат",
    sizeNote: "Дизайн заново ляжет на выбранный формат.",
    heartCut: "Всё вне сердца отрезается",
    heartNote: "Пазл в форме сердца: всё за красной линией отрезается и не видно. Лица и надписи держите внутри синего сердца.",
    heartNoteQuick: "Пазл в форме сердца: всё, что вне сердца, отрезается и не видно. Лица и надписи держите ближе к середине, подальше от края сердца.",
    heartCaption: "Сердце вырезается из этого файла: что вне его, на пазл не попадёт.",
    format: "Расположение",
    wide: "Горизонтально",
    tall: "Вертикально",
    formatNote: "Выберите по фото. Пазл тот же, он просто поворачивается.",
    ownFile: "Фото или готовый дизайн на весь пазл",
    edgeNote: "По {mm} мм с каждого края картинки уходят за край пазла и не видны: не ставьте лица и надписи к самому краю.",
    onPuzzle: "На пазле",
    printFile: "Файл для печати",
    flatCaption: "Файл для печати {w} × {h} см: пазл {bw} × {bh} см и по {mm} мм поля с каждой стороны.",
    approx: "Изображение примерное: линии деталей только показывают, как режется пазл.",
    alt: "Пазл с вашим дизайном",
  },
  en: {
    size: "Format",
    sizeNote: "The design is laid out again on the format you pick.",
    heartCut: "Everything outside the heart is cut off",
    heartNote: "The puzzle is a heart: everything outside the red line is cut off and not seen. Keep faces and text inside the blue heart.",
    heartNoteQuick: "The puzzle is a heart: everything outside the heart is cut off and not seen. Keep faces and text towards the middle, away from the edge of the heart.",
    heartCaption: "The heart is cut out of this file: what is outside it does not reach the puzzle.",
    format: "Orientation",
    wide: "Landscape",
    tall: "Portrait",
    formatNote: "Pick it by the photo. The puzzle is the same, only turned.",
    ownFile: "A photo or a ready design over the whole puzzle",
    edgeNote: "{mm} mm at every edge of the picture goes past the edge of the puzzle and is not seen: keep faces and text away from the very edge.",
    onPuzzle: "On the puzzle",
    printFile: "Print file",
    flatCaption: "Print file {w} × {h} cm: the puzzle is {bw} × {bh} cm, plus {mm} mm on every side.",
    approx: "The picture is approximate: the lines only show how the puzzle is cut into pieces.",
    alt: "The puzzle with your design",
  },
});

/** The same of the mouse pad: one format, no pieces, no shapes. */
const studioMousePadT = defineStudioStrings({
  ro: {
    format: "Așezarea",
    wide: "Orizontal",
    tall: "Vertical",
    formatNote: "Alege după fotografie. Mousepad-ul e același, doar se întoarce.",
    ownFile: "O fotografie de orice proporții sau un design gata, pe tot mousepad-ul",
    edgeNote: "Câte {mm} mm de la fiecare margine a imaginii trec peste muchia mousepad-ului și nu se văd: nu pune fețele și textele chiar la margine.",
    onPuzzle: "Pe mousepad",
    printFile: "Fișierul de tipar",
    flatCaption: "Fișierul de tipar {w} × {h} cm: mousepad-ul {bw} × {bh} cm și câte {mm} mm de margine pe fiecare parte. Linia întreruptă e muchia mousepad-ului.",
    approx: "Așa arată mousepad-ul, fără marginea care nu se vede. Imaginea e aproximativă.",
    alt: "Mousepad-ul cu designul tău",
    edge: "Muchia mousepad-ului",
  },
  ru: {
    format: "Расположение",
    wide: "Горизонтально",
    tall: "Вертикально",
    formatNote: "Выберите по фото. Коврик тот же, он просто поворачивается.",
    ownFile: "Фото любых пропорций или готовый дизайн на весь коврик",
    edgeNote: "По {mm} мм с каждого края картинки уходят за край коврика и не видны: не ставьте лица и надписи к самому краю.",
    onPuzzle: "На коврике",
    printFile: "Файл для печати",
    flatCaption: "Файл для печати {w} × {h} см: коврик {bw} × {bh} см и по {mm} мм поля с каждой стороны. Пунктир — край коврика.",
    approx: "Так выглядит коврик, без полей, которые не видны. Изображение примерное.",
    alt: "Коврик с вашим дизайном",
    edge: "Край коврика",
  },
  en: {
    format: "Orientation",
    wide: "Landscape",
    tall: "Portrait",
    formatNote: "Pick it by the photo. The pad is the same, only turned.",
    ownFile: "A photo of any proportions or a ready design over the whole pad",
    edgeNote: "{mm} mm at every edge of the picture goes past the edge of the pad and is not seen: keep faces and text away from the very edge.",
    onPuzzle: "On the pad",
    printFile: "Print file",
    flatCaption: "Print file {w} × {h} cm: the pad is {bw} × {bh} cm, plus {mm} mm on every side. The dashed line is the edge of the pad.",
    approx: "This is how the pad looks, without the edge that is not seen. The picture is approximate.",
    alt: "The mouse pad with your design",
    edge: "Edge of the pad",
  },
});

/** The line in the editor where the pad ends: nothing is cut there, the picture runs past it. */
export const mousePadEdgeText = (lang: ShopLang): string => studioMousePadT(lang)("edge");

/** What the puzzle and the mouse pad say about themselves (`isFlatFileKind`). */
type FlatTextKey = "format" | "wide" | "tall" | "formatNote" | "ownFile" | "edgeNote" | "onPuzzle" | "printFile" | "flatCaption" | "approx" | "alt";
export function studioFlatT(kind: string, lang: ShopLang): StudioT<FlatTextKey> {
  return kind === "mousepad" ? studioMousePadT(lang) : studioPuzzleT(lang);
}

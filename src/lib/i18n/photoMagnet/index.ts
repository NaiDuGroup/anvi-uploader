import type { Locale } from "@/lib/i18n";

/** «Фотомагнит» in the order wizard, the admin and the cabinet (the shop has its own texts). */
export interface PhotoMagnetStrings {
  title: string;
  /** Under the name in the product menu. */
  hint: string;
  photo: string;
  size: string;
  finish: string;
  glossy: string;
  matte: string;
  /** Polaroid: the card (absent = as the photo is) and how the photo sits on it. */
  card: string;
  cardAuto: string;
  portrait: string;
  landscape: string;
  fit: string;
  fill: string;
  whole: string;
  copiesInvalid: (max: number) => string;
}

export const PHOTO_MAGNET_STRINGS: Record<Locale, PhotoMagnetStrings> = {
  ru: {
    title: "Фотомагнит",
    hint: "Фото на магнитной основе, 9×13 – 30×42 см и полароид",
    photo: "Фото",
    size: "Размер магнита",
    finish: "Поверхность",
    glossy: "глянцевая",
    matte: "матовая",
    card: "Ориентация карточки",
    cardAuto: "как фото",
    portrait: "вертикально",
    landscape: "горизонтально",
    fit: "Фото на карточке",
    fill: "на всю рамку",
    whole: "целиком, с полями",
    copiesInvalid: (max) => `Магнитов в позиции: от 1 до ${max}`,
  },
  ro: {
    title: "Magnet foto",
    hint: "Fotografie pe suport magnetic, 9×13 – 30×42 cm și polaroid",
    photo: "Foto",
    size: "Dimensiunea magnetului",
    finish: "Suprafața",
    glossy: "lucioasă",
    matte: "mată",
    card: "Orientarea cardului",
    cardAuto: "ca fotografia",
    portrait: "vertical",
    landscape: "orizontal",
    fit: "Fotografia pe card",
    fill: "umple rama",
    whole: "întreagă, cu margini",
    copiesInvalid: (max) => `Magneți pe poziție: de la 1 la ${max}`,
  },
  en: {
    title: "Photo magnet",
    hint: "A photo on a magnetic sheet, 9×13 – 30×42 cm and polaroid",
    photo: "Photo",
    size: "Magnet size",
    finish: "Finish",
    glossy: "glossy",
    matte: "matte",
    card: "Card orientation",
    cardAuto: "as the photo",
    portrait: "portrait",
    landscape: "landscape",
    fit: "Photo on the card",
    fill: "fill the frame",
    whole: "whole, with margins",
    copiesInvalid: (max) => `Magnets per position: 1 to ${max}`,
  },
};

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
    copiesInvalid: (max) => `Magnets per position: 1 to ${max}`,
  },
};

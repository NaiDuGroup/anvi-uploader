"use client";

import { ArtworkUpload, type ArtworkState } from "@/components/shop/ArtworkUpload";
import { ShopLangProvider } from "@/components/shop/ShopLangProvider";
import type { PickedPrintMethod } from "@/lib/printClean/uploadCheck";
import type { ShopLang } from "@/lib/storefront/i18n";

/** «Загрузить свой файл» of a walk-in page: the shop's upload boxes, loaded with that step. */
export default function WalkInFiles({
  lang,
  boxes,
}: {
  lang: ShopLang;
  boxes: {
    key: string;
    label: string;
    value: ArtworkState | null;
    onChange: (next: ArtworkState | null) => void;
    printCm: { widthCm: number; heightCm: number };
    printLabel: string;
    bodyHex?: string | null;
    lidEnd?: boolean;
    /** Pillow: pictures only, printed whole up to 29×36 cm; the note on the largest size in the first box only. */
    pillow?: boolean;
    pillowMaxNote?: boolean;
    square?: boolean;
    beforeUpload: () => Promise<void>;
    exactCm?: { widthCm: number; heightCm: number } | null;
    onFit?: () => void;
    printMethod?: PickedPrintMethod | null;
  }[];
}) {
  return (
    <ShopLangProvider lang={lang}>
      {boxes.map(({ key, ...box }) => (
        <ArtworkUpload key={key} withPicture {...box} />
      ))}
    </ShopLangProvider>
  );
}

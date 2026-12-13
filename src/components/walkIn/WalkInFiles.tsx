"use client";

import { ArtworkUpload, type ArtworkState } from "@/components/shop/ArtworkUpload";
import { OptionPicker, type SwatchOption } from "@/components/shop/ProductBits";
import { ShopLangProvider } from "@/components/shop/ShopLangProvider";
import type { ShopLang } from "@/lib/storefront/i18n";

/** «Загрузить свой файл» of a walk-in page: the shop's upload boxes, loaded with that step. */
export default function WalkInFiles({
  lang,
  colors,
  boxes,
}: {
  lang: ShopLang;
  /** Thermos: the colour picker above the file. */
  colors?: { title: string; options: SwatchOption[]; value: string; onChange: (key: string) => void };
  boxes: {
    key: string;
    label: string;
    value: ArtworkState | null;
    onChange: (next: ArtworkState | null) => void;
    printCm: { widthCm: number; heightCm: number };
    printLabel: string;
    bodyHex?: string | null;
    lidEnd?: boolean;
    square?: boolean;
    beforeUpload: () => Promise<void>;
  }[];
}) {
  return (
    <ShopLangProvider lang={lang}>
      {colors ? <OptionPicker {...colors} /> : null}
      {boxes.map(({ key, ...box }) => (
        <ArtworkUpload key={key} {...box} />
      ))}
    </ShopLangProvider>
  );
}

import { SHOP_OG_CONTENT_TYPE, SHOP_OG_SIZE, shopOgImage } from "@/lib/storefront/ogImage";

/** /magneti-foto link preview (Romanian: preview bots send no language cookie). */
export const alt = "Magneți foto";
export const size = SHOP_OG_SIZE;
export const contentType = SHOP_OG_CONTENT_TYPE;

export default function Image() {
  return shopOgImage({
    eyebrow: "Cadouri cu poza ta",
    title: "Magneți foto",
    subtitle: "Polaroid și de la 9×13 până la 30×42 cm · ridicare din atelier sau livrare prin curier",
  });
}

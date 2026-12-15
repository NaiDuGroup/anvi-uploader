import type { ShopOrderEditDictionary } from "./types";

const num = (mdl: number) => (Number.isInteger(mdl) ? String(mdl) : mdl.toFixed(2));

export const shopOrderEditRo: ShopOrderEditDictionary = {
  bannerTitle: (n) => (n != null ? `Comandă de pe anvi.md #${n}` : "Comandă de pe anvi.md"),
  bannerText:
    "Pozițiile au prețul de pe site cât timp nu le schimbați; o poziție schimbată se calculează după lista de prețuri a studioului. Livrarea și codul promoțional rămân în preț, stocul se scade doar cu diferența. Clientul vede modificările în comanda sa de pe site.",
  payOnDelivery: "Plata la primire",
  priceHint: ({ deliveryMdl, discountMdl, promoCode, totalMdl }) =>
    [
      `Site: + livrare ${num(deliveryMdl)} lei`,
      ...(discountMdl > 0 ? [`− cod promo${promoCode ? ` ${promoCode}` : ""} ${num(discountMdl)} lei`] : []),
      `= de plată ${num(totalMdl)} lei`,
    ].join(" "),
  priceFieldIsLines: "Prețul pozițiilor; livrarea și codul promo de pe site se adaugă automat",
  rowShopPrice: "preț site",
  blockNoPrice: "poziția nu are preț — introduceți prețul manual",
  editTitle: "Editează comanda de pe site",
};

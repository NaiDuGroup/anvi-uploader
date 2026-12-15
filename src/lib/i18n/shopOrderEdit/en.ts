import type { ShopOrderEditDictionary } from "./types";

const num = (mdl: number) => (Number.isInteger(mdl) ? String(mdl) : mdl.toFixed(2));

export const shopOrderEditEn: ShopOrderEditDictionary = {
  bannerTitle: (n) => (n != null ? `anvi.md order #${n}` : "anvi.md order"),
  bannerText:
    "Items keep the website price until you change them; a changed item is priced by the studio price list. Delivery and the promo code stay in the price, stock moves only by the difference. The customer sees the changes in their order on the website.",
  payOnDelivery: "Pay on delivery",
  priceHint: ({ deliveryMdl, discountMdl, promoCode, totalMdl }) =>
    [
      `Website: + delivery ${num(deliveryMdl)} MDL`,
      ...(discountMdl > 0 ? [`− promo${promoCode ? ` ${promoCode}` : ""} ${num(discountMdl)} MDL`] : []),
      `= to pay ${num(totalMdl)} MDL`,
    ].join(" "),
  priceFieldIsLines: "Items price; website delivery and promo are added automatically",
  rowShopPrice: "website price",
  blockNoPrice: "the item has no price — enter it by hand",
  editTitle: "Edit website order",
};

import type { ShopOrderEditDictionary } from "./types";

const num = (mdl: number) => (Number.isInteger(mdl) ? String(mdl) : mdl.toFixed(2));

export const shopOrderEditRu: ShopOrderEditDictionary = {
  bannerTitle: (n) => (n != null ? `Заказ с сайта anvi.md #${n}` : "Заказ с сайта anvi.md"),
  bannerText:
    "Позиции стоят как на сайте, пока вы их не меняете; изменённая позиция считается по прайсу студии. Доставка и промокод остаются в цене, склад списывается только на разницу. Клиент увидит изменения в своём заказе на сайте.",
  payOnDelivery: "Оплата при получении",
  priceHint: ({ deliveryMdl, discountMdl, promoCode, totalMdl }) =>
    [
      `Сайт: + доставка ${num(deliveryMdl)} лей`,
      ...(discountMdl > 0 ? [`− промокод${promoCode ? ` ${promoCode}` : ""} ${num(discountMdl)} лей`] : []),
      `= к оплате ${num(totalMdl)} лей`,
    ].join(" "),
  priceFieldIsLines: "Цена позиций; доставка и промокод сайта добавятся сами",
  rowShopPrice: "цена сайта",
  blockNoPrice: "у позиции нет цены — укажите цену вручную",
  editTitle: "Редактировать заказ сайта",
};

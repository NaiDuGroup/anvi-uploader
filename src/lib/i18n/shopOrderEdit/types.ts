/** Staff edit of a storefront (anvi.md) order in the admin order wizard. */
export interface ShopOrderEditDictionary {
  /** Banner title over the wizard. */
  bannerTitle: (orderNumber: number | null) => string;
  /** Banner text: how prices, delivery and stock behave. */
  bannerText: string;
  /** Payment line of the banner. */
  payOnDelivery: string;
  /** Under the price field: what the buyer pays in all. */
  priceHint: (o: { deliveryMdl: number; discountMdl: number; promoCode: string | null; totalMdl: number }) => string;
  /** Tooltip of the price field. */
  priceFieldIsLines: string;
  /** Next to a row's price: still the buyer's price. */
  rowShopPrice: string;
  /** «Далее» blocked: a row of a storefront order without a price. */
  blockNoPrice: string;
  /** Tooltip of «Редактировать» on a storefront order in the orders list. */
  editTitle: string;
}

import type { OrderEditDictionary } from "./types";

const at = (when: string | null): string => (when ? ` (${when})` : "");

export const orderEditRu: OrderEditDictionary = {
  changedShort: "Заказ изменили, пока форма была открыта. Откройте его заново.",
  changedTitle: "Заказ изменился, пока вы его правили",
  changedBy: (by, when) => {
    switch (by.who) {
      case "self":
        return `Вы уже сохранили этот заказ${at(when)}, например в другой вкладке.`;
      case "staff":
        return `${by.name} изменил(а) заказ${at(when)}.`;
      case "dealer":
        return `Дилер ${by.name ?? ""} изменил заказ${at(when)}.`.replace("  ", " ");
      case "client":
        return `Клиент ${by.name ?? ""} изменил заказ${at(when)}.`.replace("  ", " ");
      case "studio":
        return `Студия изменила заказ${at(when)}.`;
      case "cabinet":
        return `Заказ изменили в вашем кабинете${at(when)}, например в другой вкладке.`;
      default:
        return "Заказ изменили после того, как вы его открыли.";
    }
  },
  notSaved: "Ваши изменения ещё не сохранены.",
  reopen: "Открыть заново",
  reopenHint: "Если открыть заново, вы увидите заказ как он есть сейчас. То, что вы поменяли в этой форме, пропадёт.",
  saveAnyway: "Сохранить мой вариант",
  saveAnywayHint:
    "Заказ станет таким, как в этой форме. Изменения, сделанные без вас, пропадут: новые позиции удалятся, заменённые файлы вернутся к прежним.",
  back: "Вернуться к форме",

  priceByHand: (sum) => `Цена указана вручную. По позициям выходит ${sum}.`,
  priceApart: (sum) => `Цена заказа отличается от суммы позиций: ${sum}.`,
  priceEmpty: (sum) => `Цена не указана. По позициям выходит ${sum}.`,
  useLineSum: (sum) => `Поставить ${sum}`,

  dealerPriceNow: (price) => `Цена позиций в заказе сейчас: ${price}. Она останется, если их не менять.`,
  dealerPriceKept: "Позиции не изменились, их цена прежняя.",
  listPrice: (price, was) => (was ? `По прайсу ${price}, было ${was}` : `По прайсу ${price}`),
  photoPrint: "Фото на фотобумаге",
  notPhoto: "Не фото",
  notOnList: "Нет в прайсе. Укажите цену.",
};

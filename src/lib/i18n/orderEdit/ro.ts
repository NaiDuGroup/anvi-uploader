import type { OrderEditDictionary } from "./types";

const at = (when: string | null): string => (when ? ` (${when})` : "");

export const orderEditRo: OrderEditDictionary = {
  changedShort: "Comanda a fost modificată cât timp formularul era deschis. Deschideți-o din nou.",
  changedTitle: "Comanda s-a schimbat cât timp o editați",
  changedBy: (by, when) => {
    switch (by.who) {
      case "self":
        return `Ați salvat deja această comandă${at(when)}, de exemplu în altă filă.`;
      case "staff":
        return `${by.name} a modificat comanda${at(when)}.`;
      case "dealer":
        return `Dealerul ${by.name ?? ""} a modificat comanda${at(when)}.`.replace("  ", " ");
      case "client":
        return `Clientul ${by.name ?? ""} a modificat comanda${at(when)}.`.replace("  ", " ");
      case "studio":
        return `Studioul a modificat comanda${at(when)}.`;
      case "cabinet":
        return `Comanda a fost modificată din cabinetul dvs.${at(when)}, de exemplu în altă filă.`;
      default:
        return "Comanda a fost modificată după ce ați deschis-o.";
    }
  },
  notSaved: "Modificările dvs. nu sunt încă salvate.",
  reopen: "Deschide din nou",
  reopenHint: "Dacă o deschideți din nou, veți vedea comanda așa cum este acum. Ce ați schimbat în acest formular se va pierde.",
  saveAnyway: "Salvează varianta mea",
  saveAnywayHint:
    "Comanda va fi așa cum este în acest formular. Modificările făcute fără dvs. se vor pierde: pozițiile noi se șterg, fișierele înlocuite revin la cele vechi.",
  back: "Înapoi la formular",

  priceByHand: (sum) => `Prețul este introdus manual. Pozițiile însumează ${sum}.`,
  priceApart: (sum) => `Prețul comenzii diferă de suma pozițiilor: ${sum}.`,
  priceEmpty: (sum) => `Prețul nu este indicat. Pozițiile însumează ${sum}.`,
  useLineSum: (sum) => `Pune ${sum}`,

  dealerPriceNow: (price) => `Prețul pozițiilor din comandă acum: ${price}. Rămâne același dacă nu le schimbați.`,
  dealerPriceKept: "Pozițiile nu s-au schimbat, prețul lor rămâne același.",
  listPrice: (price, was) => (was ? `După lista de prețuri ${price}, era ${was}` : `După lista de prețuri ${price}`),
  photoPrint: "Fotografie pe hârtie foto",
  notPhoto: "Nu e foto",
  notOnList: "Nu este în lista de prețuri. Indicați prețul.",
};

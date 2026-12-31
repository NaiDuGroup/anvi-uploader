import { shopBcTotalMdl } from "./businessCards";
import { DELIVERY_DISPLAY_PRICE } from "./checkout";
import { formatPrice } from "./format";
import type { Localized, ShopLang } from "./i18n";
import { SHOP_MAGNET_LEAD_TIME } from "./leadTime";
import { magnetUnitPrice, SHOP_DOC_PRICES, SHOP_MAGNET_SIZES, SHOP_PHOTO_SIZES, SHOP_PRINT_MAX_FILES } from "./printPrices";
import { psProduct } from "./printShop/config";
import { psFromPerPiece } from "./printShop/pricing";
import type { ShopLfProduct } from "./largeFormat";

/**
 * Search titles, descriptions and the short text at the bottom of the
 * printing pages, in ro / ru / en. Titles name what people type into a search
 * engine («vizite Chișinău», «печать фото Кишинёв»); the headings on the page
 * stay as they are. Every price is a `{placeholder}` filled from the price
 * modules, so a text never disagrees with the calculator. Pure (unit-tested).
 */

const L = (ro: string, ru: string, en: string): Localized => ({ ro, ru, en });

export interface PrintSeoMeta {
  title: Localized;
  description: Localized;
}

export interface PrintSeoPage extends PrintSeoMeta {
  heading: Localized;
  text: Localized[];
  faq: { q: Localized; a: Localized }[];
}

export type PrintSeoPageId = "tipografie" | "cards" | "flyers" | "print" | "magnets" | "largeFormat";

/** Home page: printing next to the merch (the layout default stays for the pages without their own). */
export const HOME_SEO: PrintSeoMeta = {
  title: L(
    "Tipografie și produse personalizate în Chișinău — ANVI",
    "Печать и товары с вашим дизайном в Кишинёве — ANVI",
    "Printing and personalised products in Chișinău — ANVI",
  ),
  description: L(
    "Cărți de vizită, flyere, poze, documente și bannere, plus tricouri, căni și carnete cu designul tău. Preț online, atelier propriu în Chișinău, livrare în toată Moldova.",
    "Визитки, листовки, фото, документы и баннеры, а также футболки, кружки и блокноты с вашим дизайном. Цена онлайн, своя мастерская в Кишинёве, доставка по Молдове.",
    "Business cards, flyers, photos, documents and banners, plus T-shirts, mugs and notebooks with your design. Online prices, our own Chișinău workshop, delivery in Moldova.",
  ),
};

const DELIVERY_FAQ = {
  q: L("Cât durează și cum primesc comanda?", "Сколько ждать и как получить заказ?", "How long does it take and how do I get it?"),
  a: L(
    "De obicei 1–2 zile lucrătoare; pentru tiraje mari poate dura mai mult. Ridici gratuit din atelierul din Chișinău sau primești prin curier: {courierChisinau} în Chișinău, {courierMoldova} în restul Moldovei.",
    "Обычно 1–2 рабочих дня; большие тиражи могут занять больше. Заберите бесплатно в мастерской в Кишинёве или закажите курьера: {courierChisinau} по Кишинёву, {courierMoldova} по остальной Молдове.",
    "Usually 1–2 working days; large runs can take longer. Pick up for free at our Chișinău workshop or use a courier: {courierChisinau} in Chișinău, {courierMoldova} elsewhere in Moldova.",
  ),
};

/** Magnets are glued by hand after the print: a day longer than paper (`SHOP_MAGNET_LEAD_TIME`). */
const MAGNET_DAYS = `${SHOP_MAGNET_LEAD_TIME.from}–${SHOP_MAGNET_LEAD_TIME.to}`;
function withMagnetTime(a: Localized): Localized {
  return L(a.ro.replace("1–2", MAGNET_DAYS), a.ru.replace("1–2", MAGNET_DAYS), a.en.replace("1–2", MAGNET_DAYS));
}

/** The print-shop page also sells invitations, which take much longer than the rest. */
const withInvitations = (a: Localized): Localized =>
  L(
    `${a.ro} Invitațiile se fac mai mult: de la {invitationDays} zile lucrătoare.`,
    `${a.ru} Приглашения делаются дольше: от {invitationDays} рабочих дней.`,
    `${a.en} Invitations take longer: from {invitationDays} working days.`,
  );

export const PRINT_SEO: Record<PrintSeoPageId, PrintSeoPage> = {
  tipografie: {
    title: L("Tipografie în Chișinău: cărți de vizită, flyere, stickere", "Типография в Кишинёве: визитки, листовки, наклейки", "Print shop in Chișinău: cards, flyers, stickers"),
    description: L(
      "Tipografie digitală în Chișinău: cărți de vizită, flyere, invitații, meniuri, calendare și stickere. Vezi prețul online, încarci macheta, iar noi tipărim în atelierul nostru.",
      "Цифровая типография в Кишинёве: визитки, листовки, приглашения, меню, календари и наклейки. Цена видна онлайн: загрузите макет, мы напечатаем в своей мастерской.",
      "Digital print shop in Chișinău: business cards, flyers, invitations, menus, calendars and stickers. See the price online, upload your design, we print it in our workshop.",
    ),
    heading: L("Tipografie digitală în Chișinău", "Цифровая типография в Кишинёве", "Digital print shop in Chișinău"),
    text: [
      L(
        "Tipărim în atelierul nostru, pe presa digitală Ricoh Pro C5200s, și tăiem pe ghilotina automată. Alegi produsul, formatul și tirajul și vezi prețul imediat, fără să aștepți o ofertă.",
        "Печатаем в своей мастерской на цифровой машине Ricoh Pro C5200s и режем на автоматической гильотине. Выберите товар, формат и тираж — цена видна сразу, ждать расчёта не нужно.",
        "We print in our own workshop on a Ricoh Pro C5200s digital press and cut on an automatic guillotine. Choose the product, size and quantity and see the price at once, with no quote to wait for.",
      ),
    ],
    faq: [
      {
        q: L("Pot comanda un tiraj mic?", "Можно заказать маленький тираж?", "Can I order a small run?"),
        a: L(
          "Da. Cărțile de vizită se comandă de la 100 de bucăți, flyerele de la 50, meniurile de la 5, iar stickerele pe foaie A4 de la o foaie.",
          "Да. Визитки — от 100 штук, листовки — от 50, меню — от 5, наклейки на листе A4 — от одного листа.",
          "Yes. Business cards start at 100 pieces, flyers at 50, menus at 5 and A4 sticker sheets at a single sheet.",
        ),
      },
      {
        q: L("Nu am machetă. Ce fac?", "У меня нет макета. Что делать?", "I have no design. What can I do?"),
        a: L(
          "Cărțile de vizită și flyerele le poți face singur în editorul online. Pentru celelalte produse încarci un fișier gata: PDF, PNG sau JPG.",
          "Визитки и листовки можно сделать самому в онлайн-редакторе. Для остальных товаров загрузите готовый файл: PDF, PNG или JPG.",
          "You can make business cards and flyers yourself in the online editor. For other products, upload a ready file: PDF, PNG or JPG.",
        ),
      },
      { q: DELIVERY_FAQ.q, a: withInvitations(DELIVERY_FAQ.a) },
    ],
  },
  cards: {
    title: L("Cărți de vizită în Chișinău — 100 buc. la {bc100}", "Визитки в Кишинёве — 100 шт. за {bc100}", "Business cards in Chișinău — 100 pcs for {bc100}"),
    description: L(
      "Cărți de vizită color 90×50 mm pe hârtie de 350 g/m², 100 buc. la {bc100}. Faci macheta în editorul online sau încarci fișierul tău. Ridicare din Chișinău sau curier.",
      "Цветные визитки 90×50 мм на бумаге 350 г/м², 100 шт. за {bc100}. Сделайте макет в онлайн-редакторе или загрузите свой файл. Самовывоз в Кишинёве или курьер.",
      "Full-colour 90×50 mm business cards on 350 gsm paper, 100 pcs for {bc100}. Design them in the online editor or upload your file. Pickup in Chișinău or courier.",
    ),
    heading: L("Tipărire cărți de vizită în Chișinău", "Печать визиток в Кишинёве", "Business card printing in Chișinău"),
    text: [
      L(
        "Facem cărți de vizită color de 90×50 mm, pe hârtie densă de 350 g/m². O sută de bucăți cu o față costă {bc100}, cu ambele fețe — {bc100two}. Poți adăuga laminare și colțuri rotunjite; prețul se schimbă pe loc.",
        "Печатаем цветные визитки 90×50 мм на плотной бумаге 350 г/м². Сто штук с одной стороны стоят {bc100}, с двух сторон — {bc100two}. Можно добавить ламинацию и скруглённые углы: цена меняется сразу.",
        "We print full-colour 90×50 mm cards on heavy 350 gsm paper. One hundred cards cost {bc100} one-sided and {bc100two} two-sided. You can add lamination and rounded corners; the price updates at once.",
      ),
    ],
    faq: [
      {
        q: L("Cum fac macheta?", "Как сделать макет?", "How do I make the design?"),
        a: L(
          "În editorul online scrii numele, telefonul și pui logoul. Dacă ai deja macheta, încarci un PDF, PNG sau JPG de 94×54 mm (cu câte 2 mm pentru tăiere).",
          "В онлайн-редакторе впишите имя, телефон и добавьте логотип. Если макет уже есть, загрузите PDF, PNG или JPG размером 94×54 мм (с запасом по 2 мм на обрезку).",
          "In the online editor, type your name and phone and add a logo. If you already have a design, upload a 94×54 mm PDF, PNG or JPG (2 mm extra on each side for cutting).",
        ),
      },
      DELIVERY_FAQ,
    ],
  },
  flyers: {
    title: L("Flyere și pliante în Chișinău — de la {flyerFrom} / buc.", "Листовки и флаеры в Кишинёве — от {flyerFrom} / шт.", "Flyers in Chișinău — from {flyerFrom} each"),
    description: L(
      "Tipărire flyere A6, A5, A4 și DL în Chișinău, de la 50 de bucăți. Faci macheta online sau încarci fișierul tău, prețul îl vezi imediat. Ridicare din atelier sau curier.",
      "Печать листовок A6, A5, A4 и DL в Кишинёве, от 50 штук. Сделайте макет онлайн или загрузите свой файл, цена видна сразу. Самовывоз или курьер.",
      "A6, A5, A4 and DL flyer printing in Chișinău, from 50 pieces. Design online or upload your file and see the price at once. Pickup at the workshop or courier.",
    ),
    heading: L("Tipărire flyere în Chișinău", "Печать листовок в Кишинёве", "Flyer printing in Chișinău"),
    text: [
      L(
        "Tipărim flyere color de la 50 de bucăți, pe hârtie de 105–350 g/m², pe o față sau pe ambele. Formate: A6, A5, A4 și DL (99×210 mm). Le putem și lamina.",
        "Печатаем цветные листовки от 50 штук на бумаге 105–350 г/м², с одной или двух сторон. Форматы: A6, A5, A4 и DL (99×210 мм). Можно заламинировать.",
        "We print colour flyers from 50 pieces on 105–350 gsm paper, one or both sides. Sizes: A6, A5, A4 and DL (99×210 mm). Lamination is available.",
      ),
    ],
    faq: [
      {
        q: L("Ce hârtie să aleg?", "Какую бумагу выбрать?", "Which paper should I choose?"),
        a: L(
          "Pentru împărțit pe stradă sau în cutii poștale ajunge 105–150 g/m². Pentru un flyer mai rigid, ca un cartonaș, alege 300–350 g/m².",
          "Для раздачи на улице или по почтовым ящикам хватит 105–150 г/м². Если нужна жёсткая листовка, как карточка, берите 300–350 г/м².",
          "For handing out or letterboxes, 105–150 gsm is enough. For a stiff, card-like flyer choose 300–350 gsm.",
        ),
      },
      {
        q: L("Pot face macheta pe site?", "Можно сделать макет на сайте?", "Can I make the design on the site?"),
        a: L(
          "Da, în editorul online: pui text, poze și logo. Sau încarci fișierul tău în PDF, PNG sau JPG.",
          "Да, в онлайн-редакторе: добавьте текст, фото и логотип. Или загрузите свой файл в PDF, PNG или JPG.",
          "Yes, in the online editor: add text, photos and a logo. Or upload your own PDF, PNG or JPG.",
        ),
      },
      DELIVERY_FAQ,
    ],
  },
  print: {
    title: L("Printare poze și documente în Chișinău", "Печать фото и документов в Кишинёве", "Photo and document printing in Chișinău"),
    description: L(
      "Poze 10×15 la {photo10x15}, documente A4 alb-negru la {docBw} pagina, color la {docColor}. Încarci fișierele de pe telefon, vezi prețul și ridici din Chișinău sau primești prin curier.",
      "Фото 10×15 — {photo10x15}, документы A4: ч/б — {docBw} за страницу, цвет — {docColor}. Загрузите файлы с телефона, сразу увидите цену. Самовывоз в Кишинёве или курьер.",
      "10×15 photos for {photo10x15}, A4 documents for {docBw} a page in black and white or {docColor} in colour. Upload from your phone, see the price, pick up in Chișinău or get a courier.",
    ),
    heading: L("Printare foto și documente în Chișinău", "Печать фото и документов в Кишинёве", "Photo and document printing in Chișinău"),
    text: [
      L(
        "Fotografii de la 9×13 până la 30×45 cm și în stil polaroid: 10×15 costă {photo10x15}, 13×18 — {photo13x18}, A4 — {photoA4}. Documente A4 și A3, alb-negru sau color, pe o față sau pe ambele.",
        "Фотографии от 9×13 до 30×45 см и в стиле полароид: 10×15 стоит {photo10x15}, 13×18 — {photo13x18}, A4 — {photoA4}. Документы A4 и A3, чёрно-белые или цветные, с одной или двух сторон.",
        "Photos from 9×13 to 30×45 cm, plus polaroid style: 10×15 costs {photo10x15}, 13×18 — {photo13x18}, A4 — {photoA4}. A4 and A3 documents, black and white or colour, one or both sides.",
      ),
    ],
    faq: [
      {
        q: L("Pot trimite pozele direct de pe telefon?", "Можно отправить фото прямо с телефона?", "Can I send photos straight from my phone?"),
        a: L(
          "Da. Alegi pozele din galerie, inclusiv cele făcute cu iPhone (HEIC). Site-ul îți arată dacă poza se va tăia la formatul ales sau dacă este prea mică.",
          "Да. Выберите снимки из галереи, в том числе с iPhone (HEIC). Сайт покажет, если фото обрежется под выбранный размер или если оно слишком маленькое.",
          "Yes. Pick photos from your gallery, iPhone ones (HEIC) included. The site shows you if a photo will be cropped at the chosen size or is too small.",
        ),
      },
      {
        q: L("Ce documente pot încărca?", "Какие документы можно загрузить?", "Which documents can I upload?"),
        a: L(
          "PDF, Word (DOC, DOCX, ODT, RTF), JPG și PNG. Până la {maxFiles} de fișiere într-o comandă de printare.",
          "PDF, Word (DOC, DOCX, ODT, RTF), JPG и PNG. До {maxFiles} файлов в одной позиции.",
          "PDF, Word (DOC, DOCX, ODT, RTF), JPG and PNG. Up to {maxFiles} files in one print item.",
        ),
      },
      DELIVERY_FAQ,
    ],
  },
  magnets: {
    title: L("Magneți foto cu pozele tale în Chișinău — de la {magnetFrom}", "Фотомагниты на холодильник в Кишинёве — от {magnetFrom}", "Photo magnets in Chișinău — from {magnetFrom} each"),
    description: L(
      "Magneți de frigider cu pozele tale: polaroid, 9×13 și 10×15 la {magnet10x15}, până la 30×42 cm. Încarci pozele de pe telefon și vezi prețul pe loc. Ridicare din Chișinău sau curier.",
      "Магниты на холодильник с вашими фото: полароид, 9×13 и 10×15 по {magnet10x15}, до 30×42 см. Загрузите снимки с телефона и сразу увидите цену. Самовывоз в Кишинёве или курьер.",
      "Fridge magnets with your photos: polaroid, 9×13 and 10×15 for {magnet10x15}, up to 30×42 cm. Upload from your phone and see the price at once. Pickup in Chișinău or courier.",
    ),
    heading: L("Magneți foto personalizați în Chișinău", "Фотомагниты на заказ в Кишинёве", "Custom photo magnets in Chișinău"),
    text: [
      L(
        "Un magnet foto este o fotografie adevărată, lipită pe folie magnetică și tăiată la dimensiune. Polaroid, 9×13 și 10×15 costă {magnet10x15} bucata, 13×18 — {magnet13x18}, A4 — {magnetA4}. Magneții sunt mați; dacă vrei, alegi finisajul lucios, la același preț. Poți pune în aceeași comandă și poze obișnuite, pe hârtie.",
        "Фотомагнит — это настоящая фотография, наклеенная на магнитный лист и обрезанная по размеру. Полароид, 9×13 и 10×15 стоят {magnet10x15} за штуку, 13×18 — {magnet13x18}, A4 — {magnetA4}. Магниты матовые; при желании выберите глянцевые, цена та же. В тот же заказ можно добавить и обычные фото на бумаге.",
        "A photo magnet is a real photo glued on a magnetic sheet and cut to size. Polaroid, 9×13 and 10×15 cost {magnet10x15} each, 13×18 — {magnet13x18}, A4 — {magnetA4}. Magnets are matte; choose glossy if you prefer, at the same price. You can add ordinary paper photos to the same order.",
      ),
    ],
    faq: [
      {
        q: L("Pot comanda un singur magnet?", "Можно заказать один магнит?", "Can I order a single magnet?"),
        a: L(
          "Da, de la o bucată. Fiecare magnet poate avea altă poză și altă dimensiune.",
          "Да, от одной штуки. На каждом магните может быть своё фото и свой размер.",
          "Yes, from one piece. Each magnet can have its own photo and size.",
        ),
      },
      {
        q: L("Ce dimensiuni faceți?", "Какие есть размеры?", "Which sizes do you make?"),
        a: L(
          "Polaroid și de la 9×13 până la 30×42 cm. Pentru frigider se potrivesc bine 9×13 și 10×15.",
          "Полароид и от 9×13 до 30×42 см. Для холодильника удобны 9×13 и 10×15.",
          "Polaroid and from 9×13 to 30×42 cm. For a fridge, 9×13 and 10×15 work well.",
        ),
      },
      { q: DELIVERY_FAQ.q, a: withMagnetTime(DELIVERY_FAQ.a) },
    ],
  },
  largeFormat: {
    title: L("Print mare format în Chișinău: bannere, autocolant", "Широкоформатная печать в Кишинёве: баннеры, самоклейка", "Large-format printing in Chișinău: banners, vinyl"),
    description: L(
      "Bannere, autocolant Oracal, postere, canvas și roll-up la mărimea ta. Calculezi prețul online și încarci fișierul. Tipărim în atelierul nostru din Chișinău.",
      "Баннеры, самоклейка Oracal, постеры, холсты и roll-up в вашем размере. Посчитайте цену онлайн и загрузите файл. Печатаем в своей мастерской в Кишинёве.",
      "Banners, Oracal vinyl, posters, canvas and roll-ups in your size. Work out the price online and upload your file. Printed in our own Chișinău workshop.",
    ),
    heading: L("Print mare format în Chișinău", "Широкоформатная печать в Кишинёве", "Large-format printing in Chișinău"),
    text: [
      L(
        "Bannerele pentru exterior le tipărim până la 132 cm lățime dintr-o bucată, autocolantul — până la 157 cm. Scrii lățimea și înălțimea, iar prețul apare imediat.",
        "Уличные баннеры печатаем до 132 см шириной одним полотном, самоклейку — до 157 см. Впишите ширину и высоту — цена появится сразу.",
        "We print outdoor banners up to 132 cm wide in one piece and vinyl up to 157 cm. Type the width and height and the price appears at once.",
      ),
    ],
    faq: [
      {
        q: L("Puneți capse la banner?", "Ставите люверсы на баннер?", "Do you add eyelets to banners?"),
        a: L(
          "Da. Pe pagina bannerului alegi capse, margini sudate și buzunare pentru țeavă sau cablu, iar costul lor intră în preț.",
          "Да. На странице баннера выберите люверсы, проклейку края и карманы под трубу или трос — их стоимость сразу войдёт в цену.",
          "Yes. On the banner page choose eyelets, a welded hem and pockets for a pole or rope; their cost is added to the price.",
        ),
      },
      DELIVERY_FAQ,
    ],
  },
};

/** Titles of the wide-format product pages (descriptions come from the product copy). */
export const LF_SEO_TITLE: Record<ShopLfProduct, Localized> = {
  banner: L("Banner publicitar în Chișinău, la mărimea ta", "Печать баннеров в Кишинёве, ваш размер", "Banner printing in Chișinău, any size"),
  autocolant: L("Autocolant Oracal cu print în Chișinău", "Печать на самоклейке Oracal в Кишинёве", "Printed Oracal vinyl in Chișinău"),
  canvas: L("Tablou canvas cu poza ta în Chișinău", "Фото на холсте в Кишинёве", "Photo on canvas in Chișinău"),
  poster: L("Printare postere și afișe în Chișinău", "Печать постеров и афиш в Кишинёве", "Poster printing in Chișinău"),
  rollup: L("Roll-up cu stand și print în Chișinău", "Roll-up со стойкой и печатью в Кишинёве", "Roll-up with stand and print in Chișinău"),
  xbanner: L("X-banner cu stand și print în Chișinău", "X-banner со стойкой и печатью в Кишинёве", "X-banner with stand and print in Chișinău"),
};

const magnetPrice = (id: string): number => magnetUnitPrice(id)!;
const photoPrice = (id: string): number => SHOP_PHOTO_SIZES.find((s) => s.id === id)!.tiers[0]!.priceMdl;

/** Values of the `{placeholders}`: live constants of the price modules. */
export function printSeoVars(lang: ShopLang): Record<string, string> {
  const lei = (n: number): string => formatPrice(n, lang);
  return {
    bc100: lei(shopBcTotalMdl(100, "one")!),
    bc100two: lei(shopBcTotalMdl(100, "two")!),
    flyerFrom: lei(psFromPerPiece(psProduct("flyers")!)),
    photo10x15: lei(photoPrice("10x15")),
    photo13x18: lei(photoPrice("13x18")),
    photoA4: lei(photoPrice("21x30")),
    magnetFrom: lei(Math.min(...SHOP_MAGNET_SIZES.map((s) => magnetPrice(s.id)))),
    magnet10x15: lei(magnetPrice("10x15")),
    magnet13x18: lei(magnetPrice("13x18")),
    magnetA4: lei(magnetPrice("21x30")),
    docBw: lei(SHOP_DOC_PRICES.A4.bw.one[0]!.priceMdl),
    docColor: lei(SHOP_DOC_PRICES.A4.color.one[0]!.priceMdl),
    courierChisinau: lei(DELIVERY_DISPLAY_PRICE.courier_chisinau),
    courierMoldova: lei(DELIVERY_DISPLAY_PRICE.courier_moldova),
    maxFiles: String(SHOP_PRINT_MAX_FILES),
    invitationDays: String(psProduct("invitations")!.leadDays),
  };
}

/** A text in one language with its prices filled in. */
export function printSeoText(text: Localized, lang: ShopLang): string {
  const vars = printSeoVars(lang);
  return text[lang].replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
}

export function printSeoMeta(page: PrintSeoMeta, lang: ShopLang): { title: string; description: string } {
  return { title: printSeoText(page.title, lang), description: printSeoText(page.description, lang) };
}

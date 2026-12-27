/** «Из Telegram» admin page texts (ru / ro / en). The bot itself talks Russian (`flow.ts`). */
import type { Locale } from "@/lib/i18n/types";
import type { TgKind, TgMuteMode, TgPaySource } from "./types";

export interface TelegramBookLabels {
  title: string;
  hint: string;
  pendingTitle: string;
  pendingEmpty: string;
  checkedTitle: string;
  checkedEmpty: string;
  /** `bought`: a purchase entered with «🛒 Купил» (kind purchase_paid, data.bought). */
  kinds: Record<TgKind | "none" | "bought", string>;
  from: (name: string, when: string) => string;
  statusConfirmed: (name: string | null, when: string) => string;
  statusRejected: (name: string | null, when: string) => string;
  rejectReason: (why: string) => string;
  lastError: (text: string) => string;
  f: {
    supplier: string;
    client: string;
    invoice: string;
    number: string;
    date: string;
    amount: string;
    payment: string;
    paidWith: string;
    paidOn: string;
    bon: string;
    photos: string;
  };
  paper: { unpaid: string; till: string; owner: string; staff: (name: string) => string; card: string };
  paySource: Record<TgPaySource, string>;
  method: { cash: string; card: string };
  bonPhoto: string;
  noBon: string;
  noInvoice: string;
  openSupplier: string;
  openClient: string;
  openInvoice: string;
  confirm: string;
  reject: string;
  rejectTitle: string;
  rejectText: string;
  rejectPlaceholder: string;
  rejectNeedReason: string;
  cancel: string;
  confirmed: string;
  rejected: string;
  offline: string;
  dupTitle: string;
  dupText: string;
  dupSave: string;
  dupLine: (doc: string, date: string, total: string, paper: boolean) => string;
  readOnly: string;
  bot: {
    title: string;
    notConnected: string;
    token: string;
    secret: string;
    yes: string;
    no: string;
    users: string;
    usersEmpty: string;
    owner: string;
    webhook: string;
    webhookOk: string;
    webhookOther: (url: string) => string;
    webhookNone: string;
    webhookUnknown: string;
    webhookError: (text: string) => string;
    connect: string;
    connected: string;
    /** «Обновить меню бота»: commands again + the keyboard to the group. */
    refreshMenu: string;
    menuRefreshed: string;
    menuRefreshedGroup: string;
    menuWarning: (text: string) => string;
    stepsTitle: string;
    steps: string[];
    group: string;
    groupNone: string;
    readsGroup: string;
    readsYes: string;
    readsNo: string;
    readsUnknown: string;
    privacyHint: string;
    groupStepsTitle: string;
    groupSteps: string[];
    /** The group became a supergroup: its new id. */
    groupMigrated: (id: string) => string;
  };
  todayLine: (n: number) => string;
  /** Stage 2: «🛒 Купил» notes, bot questions, muted suppliers, «Нужно перечисление». */
  s2: {
    waitingTitle: string;
    waitingHint: string;
    noteLine: (sender: string, when: string) => string;
    cancelNote: string;
    cancelNoteTitle: string;
    cancelNoteText: string;
    noteCancelled: string;
    noteLinked: string;
    asksTitle: string;
    asksHint: string;
    askNote: string;
    askAnswering: (name: string) => string;
    closeAsk: string;
    closeAskTitle: string;
    closeAskText: string;
    askClosed: string;
    mutesTitle: string;
    mutesHint: string;
    muteMode: Record<TgMuteMode, string>;
    mutedBy: (name: string | null, when: string) => string;
    unmute: string;
    unmuted: string;
    toPay: string;
    confirmedBy: (name: string) => string;
    fromAsk: string;
    noPhoto: string;
    /** «Ждут вопроса»: new invoices the bot has not asked about yet. */
    asksWaiting: (n: number) => string;
    asksWaitingHint: string;
    asksWaitingMore: (n: number) => string;
    /** A «Верно» cut off midway (processing > 5 min): shown as pending again. */
    staleProcessing: string;
    /** A paper invoice entered by an earlier «Верно» that did not finish. */
    paperEntered: string;
  };
  /** maib payment orders + «Карта фирмы» linked to the card debit of the statement. */
  pay: {
    inOrderTransfer: (doc: string) => string;
    inOrderBlocked: (doc: string) => string;
    rejectInOrder: string;
    rejectInOrderReason: (doc: string) => string;
    inOrderDone: (doc: string) => string;
    cardTitle: string;
    cardText: (invoice: string, amount: string, from: string, to: string) => string;
    cardLoading: string;
    cardEmpty: string;
    cardAlreadyPaid: string;
    cardRow: (day: string, amount: string, merchant: string) => string;
    cardLeft: (left: string) => string;
    cardRemember: string;
    cardPicked: (sum: string, invoice: string) => string;
    cardLink: string;
    cardClose: string;
    cardLater: string;
    cardWithout: string;
    cardWithoutWarning: string;
    cardWithoutConfirm: string;
    cardLinked: (day: string, amount: string, merchant: string, cardAmount: string) => string;
    cardMarkedWithout: string;
    /** Paper invoice paid by card: what «Связать и подтвердить» does. */
    cardPaperNote: string;
    /** «Клиент заплатил»: an unlinked transfer of the buyer looks like this invoice's payment. */
    bankPaid: (amount: string, day: string) => string;
  };
}

const RU: TelegramBookLabels = {
  title: "Из Telegram",
  hint: "Записи, которые сотрудники прислали боту. Сальдо меняется только после «Верно».",
  pendingTitle: "На проверке",
  pendingEmpty: "Новых записей нет.",
  checkedTitle: "Проверенные (последние 50)",
  checkedEmpty: "Пока ничего не проверено.",
  kinds: {
    paper_invoice: "Накладная поставщика",
    client_paid: "Клиент заплатил",
    purchase_paid: "Мы оплатили покупку",
    purchase_note: "Купил — ждёт фактуру",
    bought: "Купил",
    invoice_ask: "Вопрос бота",
    none: "Запись",
  },
  from: (name, when) => `${name} · ${when}`,
  statusConfirmed: (name, when) => `Проверено${name ? `: ${name}` : ""} · ${when}`,
  statusRejected: (name, when) => `Отклонено${name ? `: ${name}` : ""} · ${when}`,
  rejectReason: (why) => `Причина: ${why}`,
  lastError: (t) => `Не получилось: ${t}`,
  f: {
    supplier: "Поставщик",
    client: "Клиент",
    invoice: "Фактура",
    number: "Номер",
    date: "Дата",
    amount: "Сумма",
    payment: "Оплата",
    paidWith: "Чем платили",
    paidOn: "Оплачено",
    bon: "Бон фискальный",
    photos: "Фото",
  },
  paper: {
    unpaid: "не оплачена",
    till: "наличными из кассы",
    owner: "своими деньгами (владелец)",
    staff: (n) => `своими деньгами: ${n} (фирма должна ему)`,
    card: "картой фирмы",
  },
  paySource: { firm_card: "карта фирмы", own: "свои деньги", till: "касса", transfer: "нужно перечисление" },
  method: { cash: "наличными", card: "картой" },
  bonPhoto: "есть фото",
  noBon: "без бона",
  noInvoice: "накладной в программе нет — будет добавлена бумажная",
  openSupplier: "Карточка поставщика",
  openClient: "Карточка клиента",
  openInvoice: "Открыть накладную",
  confirm: "Верно",
  reject: "Отклонить",
  rejectTitle: "Отклонить запись?",
  rejectText: "Ничего не сохранится. Сотрудник получит в Telegram причину.",
  rejectPlaceholder: "Причина, например: это не та накладная",
  rejectNeedReason: "Напишите причину",
  cancel: "Отмена",
  confirmed: "Проверено — сохранено в учёте",
  rejected: "Запись отклонена",
  offline: "Нет связи с сервером — попробуйте ещё раз",
  dupTitle: "Похоже, такая накладная уже есть",
  dupText: "У этого поставщика уже есть похожая накладная. Сохранить всё равно?",
  dupSave: "Всё равно сохранить",
  dupLine: (doc, date, total, paper) => `${doc} от ${date} на ${total}${paper ? " (бумажная)" : " (e-Factura)"}`,
  readOnly: "Только просмотр",
  bot: {
    title: "Бот для бухгалтерии",
    notConnected: "Бот не подключён.",
    token: "Токен бота",
    secret: "Секрет вебхука",
    yes: "задан",
    no: "не задан",
    users: "Кому можно писать боту",
    usersEmpty: "Список пуст — бот никого не примет.",
    owner: "владелец",
    webhook: "Вебхук",
    webhookOk: "подключён",
    webhookOther: (url) => `указывает на другой адрес: ${url}`,
    webhookNone: "не подключён",
    webhookUnknown: "Telegram не ответил",
    webhookError: (t) => `последняя ошибка Telegram: ${t}`,
    connect: "Подключить бота",
    connected: "Бот подключён",
    refreshMenu: "Обновить меню бота",
    menuRefreshed: "Меню бота обновлено",
    menuRefreshedGroup: "Меню бота обновлено, кнопки отправлены в группу",
    menuWarning: (text) => `Бот подключён, но меню не обновилось: ${text}`,
    stepsTitle: "Как подключить",
    steps: [
      "В Telegram откройте @BotFather → /newbot → имя и username бота (на «bot»). Скопируйте токен.",
      "В Vercel → Settings → Environment Variables (Production) добавьте: TELEGRAM_BOOK_BOT_TOKEN = токен; TELEGRAM_BOOK_WEBHOOK_SECRET = 32+ случайных знака (латиница, цифры, _ и -); TELEGRAM_BOOK_USERS = список «id=Имя» через запятую, владельцу добавьте «*» (например 123456789=Анатолий*,987654321=Виталий).",
      "Сделайте Redeploy.",
      "Нажмите здесь «Подключить бота».",
      "Каждый сотрудник пишет боту /start. Если его ещё нет в списке, бот ответит его Telegram id — добавьте его в TELEGRAM_BOOK_USERS и сделайте Redeploy.",
    ],
    group: "Группа (TELEGRAM_BOOK_CHAT_ID)",
    groupNone: "не задана — бот работает только в личке",
    readsGroup: "Бот видит все сообщения группы",
    readsYes: "да",
    readsNo: "нет",
    readsUnknown: "Telegram не ответил",
    privacyHint:
      "Включён режим приватности: в группе бот не видит фото. В @BotFather → /mybots → бот → Bot Settings → Group Privacy → Turn off, затем удалите бота из группы и добавьте снова.",
    groupStepsTitle: "Как подключить группу",
    groupSteps: [
      "Создайте группу в Telegram только с тремя людьми: вы, Виталий, Ангелина (или возьмите существующую). Бухгалтера не добавляйте — черновики ему не нужны.",
      "Сначала выключите режим приватности: @BotFather → /mybots → бот → Bot Settings → Group Privacy → Turn off. Иначе бот не увидит фото в группе.",
      "Добавьте бота в группу (если он уже был в ней до выключения приватности — удалите и добавьте снова).",
      "Кто-то из списка TELEGRAM_BOOK_USERS пишет в группе /start (если бот молчит — /start@username_бота). Бот ответит «id этой группы: -100…».",
      "Впишите этот id в Vercel → TELEGRAM_BOOK_CHAT_ID (с минусом) и сделайте Redeploy. «Подключить бота» нажимать заново не нужно.",
      "В группе: фото или файл начинает запись этого человека; текст бот берёт, только когда сам спросил (поставщик, сумма, номер, дата); кнопки нажимает только тот, чья запись. Кнопки внизу чата («🛒 Купил», «📄 Накладная», «💵 Клиент заплатил», «📋 Должники», «❌ Отмена») — для всех троих; если у кого-то их нет — нажмите здесь «Обновить меню бота» или напишите /menu.",
    ],
    groupMigrated: (id) => `Группа сменила номер на ${id} — впишите его в TELEGRAM_BOOK_CHAT_ID и сделайте Redeploy`,
  },
  todayLine: (n) => `Из Telegram на проверке: ${n}`,
  s2: {
    waitingTitle: "Ждут фактуру",
    waitingHint: "«🛒 Купил» без фактуры. Когда придёт e-Factura этого поставщика, бот спросит в группе, та ли это покупка.",
    noteLine: (sender, when) => `${sender} · ${when}`,
    cancelNote: "Отменить",
    cancelNoteTitle: "Отменить запись о покупке?",
    cancelNoteText: "Бот больше не будет предлагать её к новым фактурам. В учёте ничего не меняется.",
    noteCancelled: "Запись отменена",
    noteLinked: "Накладная внесена — запись ждёт «Верно»",
    asksTitle: "Вопросы бота по новым фактурам",
    asksHint: "Бот спросил в группе и ещё не получил ответа (последние 20).",
    askNote: "Предложена запись «Купил»",
    askAnswering: (name) => `Отвечает: ${name}`,
    closeAsk: "Закрыть",
    closeAskTitle: "Закрыть вопрос?",
    closeAskText: "Кнопки в группе пропадут. Фактура останется неоплаченной, как есть.",
    askClosed: "Вопрос закрыт",
    mutesTitle: "Не спрашивать про поставщиков",
    mutesHint: "Про новые фактуры этих поставщиков бот не спрашивает.",
    muteMode: { not_purchase: "это не покупка", always_transfer: "всегда перечислением" },
    mutedBy: (name, when) => `${name ?? "—"} · ${when}`,
    unmute: "Снова спрашивать",
    unmuted: "Бот снова будет спрашивать",
    toPay: "К оплате",
    confirmedBy: (name) => `Подтвердил в группе: ${name}`,
    fromAsk: "Ответ на вопрос бота о новой фактуре",
    noPhoto: "без фото",
    asksWaiting: (n) => `Ждут вопроса: ${n}`,
    asksWaitingHint: "Новые фактуры, про которые бот ещё не спросил (не больше 10 вопросов за раз) — спросит при следующих запусках.",
    asksWaitingMore: (n) => `и ещё ${n}`,
    staleProcessing: "Прошлое подтверждение оборвалось — проверьте и нажмите «Верно» ещё раз (накладная не задвоится).",
    paperEntered: "Накладная уже внесена прошлым «Верно» — повторное «Верно» её не продублирует",
  },
  pay: {
    inOrderTransfer: (doc) => `Фактура уже в платёжке maib № ${doc}. «Верно» не поставит метку «Попросили перечислить» — запись закроется с пометкой «уже в платёжке».`,
    inOrderBlocked: (doc) =>
      `Фактура уже в платёжке maib № ${doc} — отметить оплату картой или наличными нельзя (будет двойная оплата). Если её правда так оплатили — отмените платёжку на «К оплате»; иначе отклоните запись.`,
    rejectInOrder: "Отклонить: уже в платёжке",
    rejectInOrderReason: (doc) => `Фактура уже оплачивается платёжкой maib № ${doc} — отмечать оплату не нужно.`,
    inOrderDone: (doc) => `Уже была в платёжке maib № ${doc} — метка «перечислить» не ставилась`,
    cardTitle: "С каким списанием по карте связать?",
    cardText: (invoice, amount, from, to) =>
      `Фактура ${invoice} на ${amount}. Списания по карте из выписки maib за ${from} – ${to}, ещё не связанные с фактурами. Выберите одно или несколько — оплата посчитается один раз, даже если сумма другая.`,
    cardLoading: "Загружаю выписку…",
    cardEmpty: "Списание по карте ещё не пришло в выписку — подтвердите позже (после следующей загрузки выписки maib).",
    cardAlreadyPaid: "Фактура уже связана с оплатой — «Верно» просто закроет запись.",
    cardRow: (day, amount, merchant) => `${day} · ${amount} · ${merchant}`,
    cardLeft: (left) => `свободно ${left}`,
    cardRemember: "магазин запомнится как этот поставщик",
    cardPicked: (sum, invoice) => `Выбрано: ${sum} (фактура ${invoice})`,
    cardLink: "Связать и подтвердить",
    cardClose: "Закрыть",
    cardLater: "Подтвержу позже",
    cardWithout: "Отметить без выписки",
    cardWithoutWarning:
      "Старый способ: фактура помечается «Оплачено картой фирмы». Если сумма списания в выписке другая (например, одной картой оплатили две фактуры), оплата посчитается дважды и у поставщика появится ложная переплата.",
    cardWithoutConfirm: "Всё равно отметить",
    cardLinked: (day, amount, merchant, cardAmount) => `Связано со списанием по карте: ${day} · ${amount} из ${cardAmount} · ${merchant}`,
    cardMarkedWithout: "Отмечено без выписки («Оплачено картой фирмы»)",
    cardPaperNote: "Бумажная накладная будет внесена неоплаченной и связана с выбранным списанием — оплата посчитается один раз.",
    bankPaid: (amount, day) => `⚠️ Похоже, уже оплачена по банку: перевод ${amount} от ${day} — проверьте перед «Верно»`,
  },
};

const RO: TelegramBookLabels = {
  title: "Din Telegram",
  hint: "Înregistrări trimise botului de angajați. Soldul se schimbă doar după «Corect».",
  pendingTitle: "De verificat",
  pendingEmpty: "Nu sunt înregistrări noi.",
  checkedTitle: "Verificate (ultimele 50)",
  checkedEmpty: "Încă nimic verificat.",
  kinds: {
    paper_invoice: "Factura furnizorului",
    client_paid: "Clientul a plătit",
    purchase_paid: "Am plătit o achiziție",
    purchase_note: "Am cumpărat — așteaptă factura",
    bought: "Am cumpărat",
    invoice_ask: "Întrebarea botului",
    none: "Înregistrare",
  },
  from: (name, when) => `${name} · ${when}`,
  statusConfirmed: (name, when) => `Verificat${name ? `: ${name}` : ""} · ${when}`,
  statusRejected: (name, when) => `Respins${name ? `: ${name}` : ""} · ${when}`,
  rejectReason: (why) => `Motiv: ${why}`,
  lastError: (t) => `Nu s-a reușit: ${t}`,
  f: {
    supplier: "Furnizor",
    client: "Client",
    invoice: "Factura",
    number: "Număr",
    date: "Data",
    amount: "Suma",
    payment: "Plata",
    paidWith: "Cu ce s-a plătit",
    paidOn: "Achitat",
    bon: "Bon fiscal",
    photos: "Poze",
  },
  paper: {
    unpaid: "neachitată",
    till: "numerar din casă",
    owner: "banii proprii (proprietarul)",
    staff: (n) => `banii proprii: ${n} (firma îi datorează)`,
    card: "cu cardul firmei",
  },
  paySource: { firm_card: "cardul firmei", own: "banii proprii", till: "casa", transfer: "e nevoie de transfer" },
  method: { cash: "numerar", card: "card" },
  bonPhoto: "are poză",
  noBon: "fără bon",
  noInvoice: "factura nu e în program — se va adăuga una pe hârtie",
  openSupplier: "Fișa furnizorului",
  openClient: "Fișa clientului",
  openInvoice: "Deschide factura",
  confirm: "Corect",
  reject: "Respinge",
  rejectTitle: "Respingeți înregistrarea?",
  rejectText: "Nu se salvează nimic. Angajatul primește motivul în Telegram.",
  rejectPlaceholder: "Motiv, de ex.: nu este factura potrivită",
  rejectNeedReason: "Scrieți motivul",
  cancel: "Anulare",
  confirmed: "Verificat — salvat în evidență",
  rejected: "Înregistrare respinsă",
  offline: "Fără legătură cu serverul — încercați din nou",
  dupTitle: "Se pare că factura există deja",
  dupText: "Furnizorul are deja o factură asemănătoare. Salvați totuși?",
  dupSave: "Salvează totuși",
  dupLine: (doc, date, total, paper) => `${doc} din ${date} pe ${total}${paper ? " (pe hârtie)" : " (e-Factura)"}`,
  readOnly: "Doar vizualizare",
  bot: {
    title: "Botul pentru contabilitate",
    notConnected: "Botul nu este conectat.",
    token: "Tokenul botului",
    secret: "Secretul webhook-ului",
    yes: "setat",
    no: "nesetat",
    users: "Cine poate scrie botului",
    usersEmpty: "Lista e goală — botul nu acceptă pe nimeni.",
    owner: "proprietar",
    webhook: "Webhook",
    webhookOk: "conectat",
    webhookOther: (url) => `indică altă adresă: ${url}`,
    webhookNone: "neconectat",
    webhookUnknown: "Telegram nu a răspuns",
    webhookError: (t) => `ultima eroare Telegram: ${t}`,
    connect: "Conectează botul",
    connected: "Botul este conectat",
    refreshMenu: "Actualizează meniul botului",
    menuRefreshed: "Meniul botului a fost actualizat",
    menuRefreshedGroup: "Meniul botului a fost actualizat, butoanele au fost trimise în grup",
    menuWarning: (text) => `Botul este conectat, dar meniul nu s-a actualizat: ${text}`,
    stepsTitle: "Cum se conectează",
    steps: [
      "În Telegram deschideți @BotFather → /newbot → nume și username (se termină cu «bot»). Copiați tokenul.",
      "În Vercel → Settings → Environment Variables (Production) adăugați: TELEGRAM_BOOK_BOT_TOKEN = tokenul; TELEGRAM_BOOK_WEBHOOK_SECRET = 32+ caractere aleatorii (litere latine, cifre, _ și -); TELEGRAM_BOOK_USERS = lista «id=Nume» separată prin virgulă, proprietarului adăugați «*» (de ex. 123456789=Anatolii*,987654321=Vitalii).",
      "Faceți Redeploy.",
      "Apăsați aici «Conectează botul».",
      "Fiecare angajat scrie botului /start. Dacă nu e încă în listă, botul îi răspunde cu id-ul Telegram — adăugați-l în TELEGRAM_BOOK_USERS și faceți Redeploy.",
    ],
    group: "Grupul (TELEGRAM_BOOK_CHAT_ID)",
    groupNone: "nesetat — botul lucrează doar în privat",
    readsGroup: "Botul vede toate mesajele grupului",
    readsYes: "da",
    readsNo: "nu",
    readsUnknown: "Telegram nu a răspuns",
    privacyHint:
      "Modul de confidențialitate e pornit: în grup botul nu vede fotografiile. În @BotFather → /mybots → bot → Bot Settings → Group Privacy → Turn off, apoi scoateți botul din grup și adăugați-l din nou.",
    groupStepsTitle: "Cum se conectează grupul",
    groupSteps: [
      "Creați un grup în Telegram doar cu trei persoane: dvs., Vitalii, Anghelina (sau folosiți unul existent). Contabilul nu e nevoie să fie în grup.",
      "Mai întâi opriți modul de confidențialitate: @BotFather → /mybots → bot → Bot Settings → Group Privacy → Turn off. Altfel botul nu vede fotografiile din grup.",
      "Adăugați botul în grup (dacă era deja acolo înainte de a opri confidențialitatea — scoateți-l și adăugați-l din nou).",
      "Cineva din lista TELEGRAM_BOOK_USERS scrie în grup /start (dacă botul tace — /start@username_bot). Botul răspunde «id этой группы: -100…».",
      "Puneți acest id în Vercel → TELEGRAM_BOOK_CHAT_ID (cu minus) și faceți Redeploy. Nu e nevoie să apăsați din nou «Conectează botul».",
      "În grup: o fotografie sau un fișier începe înregistrarea acelei persoane; textul e luat doar când botul l-a cerut; butoanele le apasă doar cel a cărui e înregistrarea. Butoanele de sub chat («🛒 Купил», «📄 Накладная», «💵 Клиент заплатил», «📋 Должники», «❌ Отмена») sunt pentru toți trei; dacă cineva nu le vede — apăsați aici «Actualizează meniul botului» sau scrieți /menu.",
    ],
    groupMigrated: (id) => `Grupul și-a schimbat id-ul în ${id} — puneți-l în TELEGRAM_BOOK_CHAT_ID și faceți Redeploy`,
  },
  todayLine: (n) => `Din Telegram de verificat: ${n}`,
  s2: {
    waitingTitle: "Așteaptă factura",
    waitingHint: "«🛒 Am cumpărat» fără factură. Când vine e-Factura acestui furnizor, botul întreabă în grup dacă e aceeași achiziție.",
    noteLine: (sender, when) => `${sender} · ${when}`,
    cancelNote: "Anulează",
    cancelNoteTitle: "Anulați înregistrarea achiziției?",
    cancelNoteText: "Botul nu o va mai propune la facturile noi. În evidență nu se schimbă nimic.",
    noteCancelled: "Înregistrare anulată",
    noteLinked: "Factura e introdusă — înregistrarea așteaptă «Corect»",
    asksTitle: "Întrebările botului despre facturi noi",
    asksHint: "Botul a întrebat în grup și încă nu a primit răspuns (ultimele 20).",
    askNote: "Propusă înregistrarea «Am cumpărat»",
    askAnswering: (name) => `Răspunde: ${name}`,
    closeAsk: "Închide",
    closeAskTitle: "Închideți întrebarea?",
    closeAskText: "Butoanele din grup dispar. Factura rămâne neachitată, ca acum.",
    askClosed: "Întrebare închisă",
    mutesTitle: "Nu întreba despre furnizori",
    mutesHint: "Botul nu întreabă despre facturile noi ale acestor furnizori.",
    muteMode: { not_purchase: "nu e achiziție", always_transfer: "mereu prin transfer" },
    mutedBy: (name, when) => `${name ?? "—"} · ${when}`,
    unmute: "Întreabă din nou",
    unmuted: "Botul va întreba din nou",
    toPay: "De plătit",
    confirmedBy: (name) => `Confirmat în grup: ${name}`,
    fromAsk: "Răspuns la întrebarea botului despre o factură nouă",
    noPhoto: "fără poză",
    asksWaiting: (n) => `Așteaptă întrebarea: ${n}`,
    asksWaitingHint: "Facturi noi despre care botul încă n-a întrebat (cel mult 10 întrebări o dată) — va întreba la rulările următoare.",
    asksWaitingMore: (n) => `și încă ${n}`,
    staleProcessing: "Confirmarea anterioară s-a întrerupt — verificați și apăsați din nou «Corect» (factura nu se dublează).",
    paperEntered: "Factura a fost deja introdusă de «Corect» anterior — un nou «Corect» n-o dublează",
  },
  pay: {
    inOrderTransfer: (doc) => `Factura e deja în ordinul de plată maib nr. ${doc}. «Corect» nu pune marcajul «Cerut transfer» — înregistrarea se închide cu nota «deja în ordin».`,
    inOrderBlocked: (doc) =>
      `Factura e deja în ordinul de plată maib nr. ${doc} — plata cu cardul sau numerar nu poate fi marcată (ar fi plătită de două ori). Dacă chiar așa a fost plătită — anulați ordinul la «De plătit»; altfel respingeți înregistrarea.`,
    rejectInOrder: "Respinge: deja în ordin",
    rejectInOrderReason: (doc) => `Factura se plătește deja prin ordinul maib nr. ${doc} — nu trebuie marcată plata.`,
    inOrderDone: (doc) => `Era deja în ordinul maib nr. ${doc} — marcajul «transfer» nu a fost pus`,
    cardTitle: "Cu ce plată cu cardul o legăm?",
    cardText: (invoice, amount, from, to) =>
      `Factura ${invoice}, ${amount}. Plăți cu cardul din extrasul maib ${from} – ${to}, încă nelegate de facturi. Alegeți una sau mai multe — plata se numără o singură dată, chiar dacă suma diferă.`,
    cardLoading: "Se încarcă extrasul…",
    cardEmpty: "Plata cu cardul nu a apărut încă în extras — confirmați mai târziu (după următorul import maib).",
    cardAlreadyPaid: "Factura e deja legată de o plată — «Corect» doar închide înregistrarea.",
    cardRow: (day, amount, merchant) => `${day} · ${amount} · ${merchant}`,
    cardLeft: (left) => `liber ${left}`,
    cardRemember: "magazinul va fi reținut ca acest furnizor",
    cardPicked: (sum, invoice) => `Ales: ${sum} (factura ${invoice})`,
    cardLink: "Leagă și confirmă",
    cardClose: "Închide",
    cardLater: "Confirm mai târziu",
    cardWithout: "Marchează fără extras",
    cardWithoutWarning:
      "Metoda veche: factura se marchează «Plătit cu cardul firmei». Dacă suma din extras diferă (de ex. un card pentru două facturi), plata se numără de două ori și apare o supraplată falsă.",
    cardWithoutConfirm: "Marchează oricum",
    cardLinked: (day, amount, merchant, cardAmount) => `Legat de plata cu cardul: ${day} · ${amount} din ${cardAmount} · ${merchant}`,
    cardMarkedWithout: "Marcat fără extras («Plătit cu cardul firmei»)",
    cardPaperNote: "Factura pe hârtie va fi introdusă neplătită și legată de plata cu cardul aleasă — plata se numără o singură dată.",
    bankPaid: (amount, day) => `⚠️ Pare deja plătită prin bancă: transfer ${amount} din ${day} — verificați înainte de «Corect»`,
  },
};

const EN: TelegramBookLabels = {
  title: "From Telegram",
  hint: "Entries staff sent to the bot. Balances change only after «Correct».",
  pendingTitle: "To check",
  pendingEmpty: "No new entries.",
  checkedTitle: "Checked (last 50)",
  checkedEmpty: "Nothing checked yet.",
  kinds: {
    paper_invoice: "Supplier invoice",
    client_paid: "Client paid",
    purchase_paid: "We paid a purchase",
    purchase_note: "Bought — waiting for the invoice",
    bought: "Bought",
    invoice_ask: "Bot question",
    none: "Entry",
  },
  from: (name, when) => `${name} · ${when}`,
  statusConfirmed: (name, when) => `Checked${name ? `: ${name}` : ""} · ${when}`,
  statusRejected: (name, when) => `Turned down${name ? `: ${name}` : ""} · ${when}`,
  rejectReason: (why) => `Reason: ${why}`,
  lastError: (t) => `Failed: ${t}`,
  f: {
    supplier: "Supplier",
    client: "Client",
    invoice: "Invoice",
    number: "Number",
    date: "Date",
    amount: "Amount",
    payment: "Payment",
    paidWith: "Paid with",
    paidOn: "Paid on",
    bon: "Fiscal receipt",
    photos: "Photos",
  },
  paper: {
    unpaid: "unpaid",
    till: "cash from the till",
    owner: "own money (owner)",
    staff: (n) => `own money: ${n} (the company owes them)`,
    card: "company card",
  },
  paySource: { firm_card: "company card", own: "own money", till: "till", transfer: "bank transfer needed" },
  method: { cash: "cash", card: "card" },
  bonPhoto: "photo attached",
  noBon: "no receipt",
  noInvoice: "invoice not in the program — a paper invoice will be added",
  openSupplier: "Supplier card",
  openClient: "Client card",
  openInvoice: "Open invoice",
  confirm: "Correct",
  reject: "Turn down",
  rejectTitle: "Turn the entry down?",
  rejectText: "Nothing is saved. The employee gets the reason in Telegram.",
  rejectPlaceholder: "Reason, e.g.: wrong invoice",
  rejectNeedReason: "Write a reason",
  cancel: "Cancel",
  confirmed: "Checked — saved in the books",
  rejected: "Entry turned down",
  offline: "No connection to the server — try again",
  dupTitle: "This invoice seems to exist already",
  dupText: "The supplier already has a similar invoice. Save anyway?",
  dupSave: "Save anyway",
  dupLine: (doc, date, total, paper) => `${doc} of ${date} for ${total}${paper ? " (paper)" : " (e-Factura)"}`,
  readOnly: "Read only",
  bot: {
    title: "Bookkeeping bot",
    notConnected: "The bot is not connected.",
    token: "Bot token",
    secret: "Webhook secret",
    yes: "set",
    no: "not set",
    users: "Who may write to the bot",
    usersEmpty: "The list is empty — the bot accepts nobody.",
    owner: "owner",
    webhook: "Webhook",
    webhookOk: "connected",
    webhookOther: (url) => `points to another address: ${url}`,
    webhookNone: "not connected",
    webhookUnknown: "Telegram did not answer",
    webhookError: (t) => `last Telegram error: ${t}`,
    connect: "Connect the bot",
    connected: "The bot is connected",
    refreshMenu: "Update the bot menu",
    menuRefreshed: "The bot menu is updated",
    menuRefreshedGroup: "The bot menu is updated, the buttons were sent to the group",
    menuWarning: (text) => `The bot is connected, but the menu was not updated: ${text}`,
    stepsTitle: "How to connect",
    steps: [
      "In Telegram open @BotFather → /newbot → a name and a username ending in «bot». Copy the token.",
      "In Vercel → Settings → Environment Variables (Production) add: TELEGRAM_BOOK_BOT_TOKEN = the token; TELEGRAM_BOOK_WEBHOOK_SECRET = 32+ random characters (Latin letters, digits, _ and -); TELEGRAM_BOOK_USERS = «id=Name» list separated by commas, mark the owner with «*» (e.g. 123456789=Anatolii*,987654321=Vitalii).",
      "Redeploy.",
      "Press «Connect the bot» here.",
      "Each employee writes /start to the bot. If he is not on the list yet, the bot answers with his Telegram id — add it to TELEGRAM_BOOK_USERS and redeploy.",
    ],
    group: "Group (TELEGRAM_BOOK_CHAT_ID)",
    groupNone: "not set — the bot works in private chats only",
    readsGroup: "The bot sees all group messages",
    readsYes: "yes",
    readsNo: "no",
    readsUnknown: "Telegram did not answer",
    privacyHint:
      "Privacy mode is on: the bot does not see photos in the group. In @BotFather → /mybots → the bot → Bot Settings → Group Privacy → Turn off, then remove the bot from the group and add it again.",
    groupStepsTitle: "How to connect the group",
    groupSteps: [
      "Create a Telegram group with only three people: you, Vitalii, Anghelina (or use an existing one). The accountant does not need to be there.",
      "First turn privacy mode off: @BotFather → /mybots → the bot → Bot Settings → Group Privacy → Turn off. Otherwise the bot does not see photos in the group.",
      "Add the bot to the group (if it was there before privacy was turned off — remove it and add it again).",
      "Someone from TELEGRAM_BOOK_USERS writes /start in the group (if the bot is silent — /start@bot_username). The bot answers «id этой группы: -100…».",
      "Put that id into Vercel → TELEGRAM_BOOK_CHAT_ID (with the minus) and redeploy. No need to press «Connect the bot» again.",
      "In the group: a photo or file starts that person's entry; text is taken only when the bot asked for it; only the entry's author can press its buttons. The buttons under the chat («🛒 Купил», «📄 Накладная», «💵 Клиент заплатил», «📋 Должники», «❌ Отмена») are shared by all three; if someone does not see them — press «Update the bot menu» here or send /menu.",
    ],
    groupMigrated: (id) => `The group changed its id to ${id} — put it into TELEGRAM_BOOK_CHAT_ID and redeploy`,
  },
  todayLine: (n) => `From Telegram to check: ${n}`,
  s2: {
    waitingTitle: "Waiting for the invoice",
    waitingHint: "«🛒 Bought» without an invoice. When this supplier's e-Factura arrives, the bot asks in the group whether it is this purchase.",
    noteLine: (sender, when) => `${sender} · ${when}`,
    cancelNote: "Cancel",
    cancelNoteTitle: "Cancel the purchase note?",
    cancelNoteText: "The bot will no longer offer it for new invoices. Nothing changes in the books.",
    noteCancelled: "Note cancelled",
    noteLinked: "Invoice entered — the note waits for «Correct»",
    asksTitle: "Bot questions about new invoices",
    asksHint: "The bot asked in the group and has no answer yet (last 20).",
    askNote: "A «Bought» note is offered",
    askAnswering: (name) => `Answering: ${name}`,
    closeAsk: "Close",
    closeAskTitle: "Close the question?",
    closeAskText: "The buttons in the group disappear. The invoice stays unpaid, as it is.",
    askClosed: "Question closed",
    mutesTitle: "Do not ask about suppliers",
    mutesHint: "The bot does not ask about new invoices of these suppliers.",
    muteMode: { not_purchase: "not a purchase", always_transfer: "always by transfer" },
    mutedBy: (name, when) => `${name ?? "—"} · ${when}`,
    unmute: "Ask again",
    unmuted: "The bot will ask again",
    toPay: "To pay",
    confirmedBy: (name) => `Confirmed in the group: ${name}`,
    fromAsk: "Answer to the bot's question about a new invoice",
    noPhoto: "no photo",
    asksWaiting: (n) => `Waiting to be asked: ${n}`,
    asksWaitingHint: "New invoices the bot has not asked about yet (at most 10 questions at a time) — it asks on the next runs.",
    asksWaitingMore: (n) => `and ${n} more`,
    staleProcessing: "The previous confirmation was cut off — check and press «Correct» again (the invoice will not be entered twice).",
    paperEntered: "The invoice was already entered by an earlier «Correct» — pressing it again does not duplicate it",
  },
  pay: {
    inOrderTransfer: (doc) => `The invoice is already in maib payment order no. ${doc}. «Correct» puts no «Transfer requested» mark — the entry closes noted «already in an order».`,
    inOrderBlocked: (doc) =>
      `The invoice is already in maib payment order no. ${doc} — a card or cash payment cannot be marked (it would be paid twice). If it really was paid that way, cancel the order on «To pay»; otherwise reject the entry.`,
    rejectInOrder: "Reject: already in an order",
    rejectInOrderReason: (doc) => `The invoice is already being paid by maib payment order no. ${doc} — no payment mark needed.`,
    inOrderDone: (doc) => `Was already in maib payment order no. ${doc} — no «transfer» mark put`,
    cardTitle: "Which card debit does it go with?",
    cardText: (invoice, amount, from, to) =>
      `Invoice ${invoice}, ${amount}. Card debits of the maib statement ${from} – ${to} not linked to invoices yet. Pick one or more — the payment counts once even if the amount differs.`,
    cardLoading: "Loading the statement…",
    cardEmpty: "The card debit is not in the statement yet — confirm later (after the next maib import).",
    cardAlreadyPaid: "The invoice is already linked to a payment — «Correct» just closes the entry.",
    cardRow: (day, amount, merchant) => `${day} · ${amount} · ${merchant}`,
    cardLeft: (left) => `${left} free`,
    cardRemember: "the shop will be remembered as this supplier",
    cardPicked: (sum, invoice) => `Picked: ${sum} (invoice ${invoice})`,
    cardLink: "Link and confirm",
    cardClose: "Close",
    cardLater: "Confirm later",
    cardWithout: "Mark without the statement",
    cardWithoutWarning:
      "The old way: the invoice is marked «Paid by company card». If the statement amount differs (one card payment for two invoices), the payment counts twice and the supplier shows a false overpayment.",
    cardWithoutConfirm: "Mark anyway",
    cardLinked: (day, amount, merchant, cardAmount) => `Linked to the card debit: ${day} · ${amount} of ${cardAmount} · ${merchant}`,
    cardMarkedWithout: "Marked without the statement («Paid by company card»)",
    cardPaperNote: "The paper invoice will be entered unpaid and linked to the chosen card debit — the payment counts once.",
    bankPaid: (amount, day) => `⚠️ Looks already paid by bank: transfer ${amount} of ${day} — check before «Correct»`,
  },
};

export const TELEGRAM_BOOK_LABELS: Record<Locale, TelegramBookLabels> = { ru: RU, ro: RO, en: EN };

export function getTelegramBookLabels(locale: Locale): TelegramBookLabels {
  return TELEGRAM_BOOK_LABELS[locale] ?? RU;
}

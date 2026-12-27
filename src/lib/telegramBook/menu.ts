/**
 * The bot's button menu — the ONE list (pure, shared by the conversation, the webhook handler
 * and the admin «Обновить меню бота»). Every item is at once:
 *
 * - a button of the persistent reply keyboard under the input field (pressing it sends its text);
 * - a Latin /command in Telegram's «Menu» (`setMyCommands`: a-z, 0-9, _ only);
 * - a line of /help.
 *
 * Adding «📋 Должники» later = one entry here (plus, for a new kind of action, one branch in
 * `menuEvent` of `handler.ts`). The keyboard is two buttons per row in this order.
 */

/** What a menu item does: start a flow (the kind-button data the conversation already knows) or cancel. */
export type MenuAction = { type: "flow"; start: "k:bought" | "k:paper" | "k:client" } | { type: "cancel" };

export interface BotMenuItem {
  id: string;
  /** The reply-keyboard button text (sent back as a message when pressed). */
  text: string;
  /** Latin command without «/» (Telegram: 1–32 chars of a-z 0-9 _). */
  command: string;
  /** Shown in Telegram «Menu» next to the command and in /help (Telegram: 1–256 chars). */
  description: string;
  action: MenuAction;
}

export const BOT_MENU: readonly BotMenuItem[] = [
  {
    id: "bought",
    text: "🛒 Купил",
    command: "kupil",
    description: "Купил для фирмы: чек или перечисление",
    action: { type: "flow", start: "k:bought" },
  },
  {
    id: "paper",
    text: "📄 Накладная",
    command: "nakladnaya",
    description: "Бумажная накладная поставщика",
    action: { type: "flow", start: "k:paper" },
  },
  {
    id: "client",
    text: "💵 Клиент заплатил",
    command: "klient",
    description: "Клиент заплатил на месте наличными или картой",
    action: { type: "flow", start: "k:client" },
  },
  {
    id: "cancel",
    text: "❌ Отмена",
    command: "otmena",
    description: "Отменить начатую запись",
    action: { type: "cancel" },
  },
];

/** /menu: shows the keyboard again (a command only, not a button). */
export const MENU_COMMAND = { command: "menu", description: "Показать кнопки" } as const;

export interface BotCommand {
  command: string;
  description: string;
}

/** `setMyCommands` list: the flows, /menu, then «Отмена». */
export function botCommands(): BotCommand[] {
  const flows = BOT_MENU.filter((i) => i.action.type !== "cancel");
  const rest = BOT_MENU.filter((i) => i.action.type === "cancel");
  return [...flows, MENU_COMMAND, ...rest].map((i) => ({ command: i.command, description: i.description }));
}

/** Reply-keyboard rows: two buttons per row. */
export function menuKeyboard(): string[][] {
  const rows: string[][] = [];
  for (let i = 0; i < BOT_MENU.length; i += 2) rows.push(BOT_MENU.slice(i, i + 2).map((b) => b.text));
  return rows;
}

/** Emoji variation selectors and spaces do not matter; case neither. */
function normalize(text: string): string {
  return text.replace(/[\uFE0E\uFE0F\u200D]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

/** A pressed keyboard button (its exact text, emoji included) → the item; anything else → null. */
export function menuItemByText(text: string | undefined | null): BotMenuItem | null {
  if (!text) return null;
  const t = normalize(text);
  if (!t || t.length > 40) return null;
  return BOT_MENU.find((i) => normalize(i.text) === t) ?? null;
}

/** «kupil» (already stripped of «/» and «@bot») → the item. */
export function menuItemByCommand(command: string | null): BotMenuItem | null {
  if (!command) return null;
  return BOT_MENU.find((i) => i.command === command) ?? null;
}

/** Help lines «🛒 Купил — …» (/help). */
export function menuHelpLines(): string[] {
  return BOT_MENU.map((i) => `${i.text} — ${i.description.charAt(0).toLowerCase()}${i.description.slice(1)}`);
}

/**
 * The short line about an order in «Входящие»: «3 позиции · Отправлен в цех · Срочно».
 * Pure (shared by the list rows and the «О заказе» card). Orders have no
 * deadline field, so urgency is the 🔥 flag or a dealer's urgency request.
 */
export type OrderMeta = { lineCount: number; status: string; urgent: boolean };

export function orderMetaParts(
  meta: OrderMeta,
  t: {
    positions: (n: number) => string;
    status: (code: string) => string;
    urgent: string;
  },
): string[] {
  const parts: string[] = [];
  if (meta.lineCount > 0) parts.push(t.positions(meta.lineCount));
  parts.push(t.status(meta.status));
  if (meta.urgent) parts.push(t.urgent);
  return parts;
}

/** Russian plural form by number: 1 позиция, 2 позиции, 5 позиций, 21 позиция. */
export function ruPlural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** Romanian: 1 poziție, 2–19 poziții, 20+ «de poziții» (and 101–119 without «de»). */
export function roCountPhrase(n: number, one: string, other: string): string {
  if (n === 1) return `1 ${one}`;
  const m100 = n % 100;
  return m100 === 0 || m100 >= 20 ? `${n} de ${other}` : `${n} ${other}`;
}

/**
 * The short line about an order in «Входящие»: «3 позиции · Отправлен в цех · Срочно».
 * Orders have no deadline field, so urgency is the 🔥 flag or a dealer's urgency request.
 */
export type OrderMeta = { lineCount: number; status: string; urgent: boolean };

/** Romanian: 1 poziție, 2–19 poziții, 20+ «de poziții» (and 101–119 without «de»). */
export function roCountPhrase(n: number, one: string, other: string): string {
  if (n === 1) return `1 ${one}`;
  const m100 = n % 100;
  return m100 === 0 || m100 >= 20 ? `${n} de ${other}` : `${n} ${other}`;
}

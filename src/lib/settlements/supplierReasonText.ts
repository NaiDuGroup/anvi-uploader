/**
 * Why a bank payment was suggested for a supplier invoice («Номер … указан в назначении»,
 * «Сумма совпадает…», «По очереди…»). The engine (`supplierMatch.ts`) stores the reason in
 * Russian on the link; this turns a stored reason into ro / en for the interface, part by
 * part («; »). A part it does not know stays as stored. Pure.
 */
import type { Locale } from "@/lib/i18n/types";

type Part = [RegExp, (m: RegExpExecArray) => string];

const RO: Part[] = [
  [/^Номер (\S+)… \(обрезан\) указан в назначении → (\S+)$/, (m) => `Numărul ${m[1]}… (trunchiat) e indicat în destinație → ${m[2]}`],
  [/^Номер (\S+)… \(обрезан\) подходит к (\d+) фактурам$/, (m) => `Numărul ${m[1]}… (trunchiat) se potrivește cu ${m[2]} facturi`],
  [/^выбрана (\S+) по сумме$/, (m) => `aleasă ${m[1]} după sumă`],
  [/^выбрана (\S+) по дате «din»$/, (m) => `aleasă ${m[1]} după data «din»`],
  [/^Номер (\S+) указан в назначении платежа$/, (m) => `Numărul ${m[1]} e indicat în destinația plății`],
  [/^сумма фактур совпадает с платежом$/, () => "suma facturilor coincide cu plata"],
  [/^сумма совпадает$/, () => "suma coincide"],
  [/^дата «din» совпадает с датой фактуры$/, () => "data «din» coincide cu data facturii"],
  [/^дата «din» не совпадает с датой фактуры$/, () => "data «din» nu coincide cu data facturii"],
  [/^Платёж = (.+) \(последние цифры в назначении\)$/, (m) => `Plata = ${m[1]} (ultimele cifre în destinație)`],
  [/^Последние цифры (\S+) в назначении → (\S+)$/, (m) => `Ultimele cifre ${m[1]} în destinație → ${m[2]}`],
  [/^окончание подходит к нескольким фактурам — подобрано по сумме$/, () => "terminația se potrivește cu mai multe facturi — aleasă după sumă"],
  [/^Сумма совпадает с фактурой (\S+), единственной в окне (\S+) дней$/, (m) => `Suma coincide cu factura ${m[1]}, singura în intervalul ${m[2]} zile`],
  [/^Сумма совпадает с фактурой (\S+), но платежей такой суммы несколько$/, (m) => `Suma coincide cu factura ${m[1]}, dar sunt mai multe plăți cu această sumă`],
  [/^Сумма совпадает$/, () => "Suma coincide"],
  [/^таких фактур (\d+) — выбрана самая ранняя (\S+)$/, (m) => `astfel de facturi: ${m[1]} — aleasă cea mai veche, ${m[2]}`],
  [/^Платёж равен сумме (\d+) фактур: (.+)$/, (m) => `Plata e egală cu suma a ${m[1]} facturi: ${m[2]}`],
  [/^По очереди: самая ранняя неоплаченная фактура (\S+)$/, (m) => `La rând: cea mai veche factură neachitată, ${m[1]}`],
  [/^По очереди: часть платежа на фактуру (\S+)$/, (m) => `La rând: o parte din plată pe factura ${m[1]}`],
  [/^Связано вручную$/, () => "Legat manual"],
  [/^Платёжка maib № (\S+)$/, (m) => `Ordin de plată maib nr. ${m[1]}`],
];

const EN: Part[] = [
  [/^Номер (\S+)… \(обрезан\) указан в назначении → (\S+)$/, (m) => `Number ${m[1]}… (cut off) is in the purpose → ${m[2]}`],
  [/^Номер (\S+)… \(обрезан\) подходит к (\d+) фактурам$/, (m) => `Number ${m[1]}… (cut off) fits ${m[2]} invoices`],
  [/^выбрана (\S+) по сумме$/, (m) => `${m[1]} chosen by amount`],
  [/^выбрана (\S+) по дате «din»$/, (m) => `${m[1]} chosen by the «din» date`],
  [/^Номер (\S+) указан в назначении платежа$/, (m) => `Number ${m[1]} is in the payment purpose`],
  [/^сумма фактур совпадает с платежом$/, () => "the invoices add up to the payment"],
  [/^сумма совпадает$/, () => "the amount matches"],
  [/^дата «din» совпадает с датой фактуры$/, () => "the «din» date matches the invoice date"],
  [/^дата «din» не совпадает с датой фактуры$/, () => "the «din» date differs from the invoice date"],
  [/^Платёж = (.+) \(последние цифры в назначении\)$/, (m) => `Payment = ${m[1]} (last digits in the purpose)`],
  [/^Последние цифры (\S+) в назначении → (\S+)$/, (m) => `Last digits ${m[1]} in the purpose → ${m[2]}`],
  [/^окончание подходит к нескольким фактурам — подобрано по сумме$/, () => "the ending fits several invoices — chosen by amount"],
  [/^Сумма совпадает с фактурой (\S+), единственной в окне (\S+) дней$/, (m) => `The amount matches invoice ${m[1]}, the only one within ${m[2]} days`],
  [/^Сумма совпадает с фактурой (\S+), но платежей такой суммы несколько$/, (m) => `The amount matches invoice ${m[1]}, but several payments have this amount`],
  [/^Сумма совпадает$/, () => "The amount matches"],
  [/^таких фактур (\d+) — выбрана самая ранняя (\S+)$/, (m) => `${m[1]} such invoices — the oldest chosen, ${m[2]}`],
  [/^Платёж равен сумме (\d+) фактур: (.+)$/, (m) => `The payment equals ${m[1]} invoices: ${m[2]}`],
  [/^По очереди: самая ранняя неоплаченная фактура (\S+)$/, (m) => `In order: the oldest unpaid invoice ${m[1]}`],
  [/^По очереди: часть платежа на фактуру (\S+)$/, (m) => `In order: part of the payment to invoice ${m[1]}`],
  [/^Связано вручную$/, () => "Linked by hand"],
  [/^Платёжка maib № (\S+)$/, (m) => `maib payment order no. ${m[1]}`],
];

/** A stored supplier-match reason in the interface language (ru: as stored). */
export function supplierReasonText(reason: string | null | undefined, locale: Locale): string {
  const text = reason?.trim() ?? "";
  if (!text || locale === "ru") return text;
  const table = locale === "en" ? EN : RO;
  return text
    .split("; ")
    .map((part) => {
      for (const [re, make] of table) {
        const m = re.exec(part);
        if (m) return make(m);
      }
      return part;
    })
    .join("; ");
}

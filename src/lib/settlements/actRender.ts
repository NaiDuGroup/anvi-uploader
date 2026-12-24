/**
 * «Акт сверки взаиморасчётов» PDF for one party and period: shared by the act
 * download route and the payment reminder e-mail (attachment). Server only.
 */
import { buildSettlementAct } from "./act";
import { actFileName } from "./http";
import { loadSettlementLedger } from "./load";
import { actPeriodStart } from "./period";
import type { SettlementActLocale } from "./actPdf";
import type { SettlementPeriod } from "./types";

export interface RenderedAct {
  buffer: Buffer;
  name: string;
  file: { ascii: string; utf8: string };
}

export async function renderSettlementActFor(
  idno: string,
  period: SettlementPeriod,
  locale: SettlementActLocale,
): Promise<RenderedAct> {
  const ledger = await loadSettlementLedger(idno, period);
  const act = buildSettlementAct(ledger);
  const firstDay = actPeriodStart(period, ledger.entries, ledger.cutover?.partyStart ?? ledger.openingBalance?.asOfDate ?? null);
  const { renderSettlementActPdf } = await import("./actPdf");
  const buffer = await renderSettlementActPdf({ idno, name: ledger.name, period, firstDay, act, locale });
  const file = actFileName("act-sverki", ledger.name === "—" ? null : ledger.name, idno);
  return { buffer, name: ledger.name, file };
}

/** «Дата начала учёта»: stored in the accounting settings singleton (superadmin edits, accountant reads). */
import { prisma } from "@/lib/prisma";
import { getOrCreateAccountingSettings, invalidateAccountingSettings } from "@/lib/accounting/accountingSettings";
import { buildCutover, normalizeCutoverSettings, type Cutover, type CutoverSettings } from "./cutover";

export async function loadCutoverSettings(): Promise<CutoverSettings> {
  try {
    const row = await getOrCreateAccountingSettings();
    return normalizeCutoverSettings({ startDate: row.settlementsStartDate, carryMonths: row.settlementsCarryMonths });
  } catch (error) {
    // Column not migrated yet / stale client: the defaults still apply.
    console.error("settlements: cutover settings not loaded:", error);
    return normalizeCutoverSettings(null);
  }
}

export async function saveCutoverSettings(settings: CutoverSettings): Promise<CutoverSettings> {
  const s = normalizeCutoverSettings(settings);
  const startDate = new Date(`${s.startDate}T00:00:00.000Z`);
  await prisma.accountingSettings.upsert({
    where: { id: "default" },
    create: { id: "default", productionCosts: {}, settlementsStartDate: startDate, settlementsCarryMonths: s.carryMonths },
    update: { settlementsStartDate: startDate, settlementsCarryMonths: s.carryMonths },
  });
  invalidateAccountingSettings();
  return s;
}

/** Settings + the manual openings' days (those on/after the start override the automatic one). */
export async function loadCutover(manualOpenings?: ReadonlyMap<string, Date>): Promise<Cutover> {
  const settings = await loadCutoverSettings();
  if (manualOpenings) return buildCutover(settings, manualOpenings);
  let rows: Array<{ idno: string; asOfDate: Date }> = [];
  try {
    rows = await prisma.counterpartyOpeningBalance.findMany({ select: { idno: true, asOfDate: true } });
  } catch (error) {
    console.error("settlements: opening balance dates not loaded:", error);
  }
  return buildCutover(settings, new Map(rows.map((r) => [r.idno, r.asOfDate])));
}

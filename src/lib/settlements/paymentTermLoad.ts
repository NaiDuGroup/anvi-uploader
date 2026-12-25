/** «Срок оплаты, дней»: stored in the accounting settings singleton (super admin edits, accountant reads). */
import { prisma } from "@/lib/prisma";
import { getOrCreateAccountingSettings, invalidateAccountingSettings } from "@/lib/accounting/accountingSettings";
import { normalizePaymentTermDays } from "./paymentTerm";
import { normalizeSupplierTermDays } from "@/lib/bookkeeping/payables";

export async function loadPaymentTermDays(): Promise<number> {
  try {
    const row = await getOrCreateAccountingSettings();
    return normalizePaymentTermDays((row as { paymentTermDays?: unknown }).paymentTermDays);
  } catch (error) {
    // Column not migrated yet / stale client: the default still applies.
    console.error("settlements: payment term not loaded:", error);
    return normalizePaymentTermDays(null);
  }
}

export async function savePaymentTermDays(days: number): Promise<number> {
  const value = normalizePaymentTermDays(days);
  await prisma.accountingSettings.upsert({
    where: { id: "default" },
    create: { id: "default", productionCosts: {}, paymentTermDays: value },
    update: { paymentTermDays: value },
  });
  invalidateAccountingSettings();
  return value;
}

/** «Срок оплаты поставщикам, дней» (default 30): «пора платить» on «К оплате», «Сегодня», «Проверить». */
export async function loadSupplierTermDays(): Promise<number> {
  try {
    const row = await getOrCreateAccountingSettings();
    return normalizeSupplierTermDays((row as { supplierPaymentTermDays?: unknown }).supplierPaymentTermDays);
  } catch (error) {
    console.error("settlements: supplier term not loaded:", error);
    return normalizeSupplierTermDays(null);
  }
}

export async function saveSupplierTermDays(days: number): Promise<number> {
  const value = normalizeSupplierTermDays(days);
  await prisma.accountingSettings.upsert({
    where: { id: "default" },
    create: { id: "default", productionCosts: {}, supplierPaymentTermDays: value },
    update: { supplierPaymentTermDays: value },
  });
  invalidateAccountingSettings();
  return value;
}

/**
 * Supplier bank accounts («Скопировать реквизиты», stage 4 payment orders).
 *
 * Source: the `<Supplier><BankAccount>` of the supplier's purchase invoice XMLs
 * (`PurchaseInvoice.rawXml`). Kept in a small cache table (`supplier_bank_accounts`)
 * rather than parsed on every read: the XMLs are large (TOASTed text, ~10–20 KB
 * each, ~1.4k rows), an account rarely changes, and stage 4 needs the accounts of
 * many suppliers at once. The cache is filled by the purchase sync (each fetched
 * XML) and lazily on read for suppliers it does not know yet or whose newest
 * invoice is newer than the cached one; the newest invoice with an account wins.
 * Our own account (company profile, also under `<Buyer>`) is never taken.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrCreateCompanyProfile } from "@/lib/invoice/companyProfile";
import { parseSupplierBankAccount } from "@/lib/efactura/parseBankAccount";
import type { SupplierBankDto } from "@/lib/bookkeeping/payables";

async function ownIbans(): Promise<string[]> {
  try {
    const c = await getOrCreateCompanyProfile();
    return c.iban ? [c.iban] : [];
  } catch {
    return [];
  }
}

/** Sync hook: remembers the account of a freshly fetched invoice when it is the newest. Never throws. */
export async function rememberSupplierBankAccount(input: {
  invoiceId: string;
  supplierIdno: string | null;
  issueDate: Date | null;
  xml: string;
}): Promise<void> {
  if (!input.supplierIdno) return;
  try {
    const account = parseSupplierBankAccount(input.xml, await ownIbans());
    if (!account) return;
    const existing = await prisma.supplierBankAccount.findUnique({ where: { supplierIdno: input.supplierIdno } });
    if (existing?.sourceIssueDate && input.issueDate && existing.sourceIssueDate > input.issueDate) return;
    const data = { ...account, sourceInvoiceId: input.invoiceId, sourceIssueDate: input.issueDate };
    await prisma.supplierBankAccount.upsert({
      where: { supplierIdno: input.supplierIdno },
      create: { supplierIdno: input.supplierIdno, ...data },
      // A BIC typed for another account does not carry over to a new IBAN.
      update: existing && existing.iban !== account.iban ? { ...data, ...CLEAR_MANUAL_BIC } : data,
    });
  } catch (error) {
    console.error("supplier bank account not saved:", error);
  }
}

const CLEAR_MANUAL_BIC = { manualBic: null, manualBicBy: null, manualBicAt: null } as const;

interface SectionRow {
  supplier_idno: string;
  id: string;
  issue_date: Date | null;
  section: string | null;
}

/**
 * Accounts for these IDNOs. `newest`: newest invoice date per IDNO (when known),
 * to refresh a cached account taken from an older invoice.
 */
export async function loadSupplierBankAccounts(
  idnos: readonly string[],
  newest?: ReadonlyMap<string, Date | null>,
): Promise<Map<string, SupplierBankDto>> {
  const out = new Map<string, SupplierBankDto>();
  const list = [...new Set(idnos.filter(Boolean))];
  if (list.length === 0) return out;
  const cached = await prisma.supplierBankAccount.findMany({ where: { supplierIdno: { in: list } } });
  const byIdno = new Map(cached.map((c) => [c.supplierIdno, c]));
  const todo: string[] = [];
  for (const idno of list) {
    const c = byIdno.get(idno);
    const latest = newest?.get(idno) ?? null;
    if (!c || (latest && c.sourceIssueDate && latest > c.sourceIssueDate)) todo.push(idno);
    if (c) out.set(idno, { iban: c.iban, bankName: c.bankName, bic: c.bic, manualBic: c.manualBic });
  }
  if (todo.length === 0) return out;

  try {
    // Only the <Supplier> element leaves the database; the newest invoice with an MD account per IDNO.
    const rows = await prisma.$queryRaw<SectionRow[]>(Prisma.sql`
      SELECT DISTINCT ON (supplier_idno) supplier_idno, id, issue_date,
             substring(raw_xml from '<Supplier\\M.*?</Supplier>') AS section
        FROM purchase_invoices
       WHERE supplier_idno IN (${Prisma.join(todo)})
         AND raw_xml IS NOT NULL
         AND substring(raw_xml from '<Supplier\\M.*?</Supplier>') ~ 'Account="[^"]*[Mm][Dd][0-9]{2}'
       ORDER BY supplier_idno, issue_date DESC NULLS LAST, id`);
    const own = await ownIbans();
    for (const r of rows) {
      const account = parseSupplierBankAccount(r.section, own);
      if (!account) continue;
      const prev = byIdno.get(r.supplier_idno);
      const keepManual = prev && prev.iban === account.iban ? prev.manualBic : null;
      out.set(r.supplier_idno, { iban: account.iban, bankName: account.bankName, bic: account.bic, manualBic: keepManual });
      const data = { ...account, sourceInvoiceId: r.id, sourceIssueDate: r.issue_date };
      await prisma.supplierBankAccount.upsert({
        where: { supplierIdno: r.supplier_idno },
        create: { supplierIdno: r.supplier_idno, ...data },
        update: prev && prev.iban !== account.iban ? { ...data, ...CLEAR_MANUAL_BIC } : data,
      });
    }
  } catch (error) {
    console.error("supplier bank accounts not refreshed:", error);
  }
  return out;
}

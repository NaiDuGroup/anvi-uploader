/**
 * Test-only in-memory stand-in for the slice of Prisma the matcher uses
 * (bank transactions, fiscal invoices, payment allocations). Supports the
 * where / select / orderBy shapes found in `autoMatch.ts` and `paidStatus.ts`
 * — not a general Prisma emulator.
 */
import { Prisma } from "@prisma/client";

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

export interface FakeTx {
  id: string;
  statementId?: string;
  bookingDate: Date;
  direction?: string;
  amount: string | number;
  currency?: string;
  counterpartyIdno?: string | null;
  counterpartyName?: string | null;
  purpose?: string | null;
  documentNumber?: string | null;
  matchStatus?: string;
}

export interface FakeInvoice {
  id: string;
  seria: string;
  number: string;
  eFacturaStatus?: number;
  issueDate: Date | null;
  totalAmount: string | number | null;
  buyerIdno?: string | null;
  buyerName?: string | null;
  paidAt?: Date | null;
  receiptSettledAt?: Date | null;
  redirections?: string | null;
  writtenOffAmount?: string | number | null;
  writtenOffAt?: Date | null;
  writtenOffReason?: string | null;
  writtenOffKind?: string;
}

export interface FakeAllocation {
  id?: string;
  bankTransactionId: string;
  fiscalInvoiceId: string;
  amount: string | number;
  matchedBy?: string;
  confidence?: number | null;
  feeWriteOff?: string | number | null;
}

const D = (v: unknown) => new Prisma.Decimal(v as string);
const isDecimal = (v: unknown): v is Prisma.Decimal => v instanceof Prisma.Decimal;

function cmp(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (isDecimal(a) || isDecimal(b)) return D(a).comparedTo(D(b));
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

function eq(a: unknown, b: unknown): boolean {
  if (a == null || b == null) return a == null && b == null;
  return cmp(a, b) === 0;
}

export function createFakeReconDb(seed: {
  transactions?: FakeTx[];
  invoices?: FakeInvoice[];
  allocations?: FakeAllocation[];
}) {
  let seq = 0;
  const nextId = (p: string) => `${p}-${++seq}`;
  const created = (n: number) => new Date(Date.UTC(2020, 0, 1) + n * 1000);

  const transactions: Row[] = (seed.transactions ?? []).map((t, i) => ({
    statementId: "st-1",
    direction: "CREDIT",
    currency: "MDL",
    counterpartyIdno: null,
    counterpartyName: null,
    purpose: null,
    documentNumber: null,
    matchStatus: "UNMATCHED",
    createdAt: created(i),
    ...t,
    amount: D(t.amount),
  }));
  const invoices: Row[] = (seed.invoices ?? []).map((f, i) => ({
    eFacturaStatus: 3,
    buyerIdno: null,
    buyerName: null,
    paidAt: null,
    receiptSettledAt: null,
    redirections: null,
    writtenOffAt: null,
    writtenOffReason: null,
    writtenOffById: null,
    writtenOffKind: "cash_pko",
    createdAt: created(i),
    ...f,
    totalAmount: f.totalAmount == null ? null : D(f.totalAmount),
    writtenOffAmount: f.writtenOffAmount == null ? null : D(f.writtenOffAmount),
  }));
  const allocations: Row[] = (seed.allocations ?? []).map((a, i) => ({
    id: a.id ?? nextId("al"),
    invoiceId: null,
    matchedBy: "AUTO",
    confidence: null,
    matchedById: null,
    note: null,
    createdAt: created(i),
    ...a,
    amount: D(a.amount),
    feeWriteOff: a.feeWriteOff == null ? null : D(a.feeWriteOff),
  }));

  const relations: Record<string, Record<string, (row: Row) => Row[] | Row | null>> = {
    bankTransaction: {
      allocations: (r) => allocations.filter((a) => a.bankTransactionId === r.id),
    },
    fiscalInvoice: {
      allocations: (r) => allocations.filter((a) => a.fiscalInvoiceId === r.id),
    },
    paymentAllocation: {
      bankTransaction: (r) => transactions.find((t) => t.id === r.bankTransactionId) ?? null,
      fiscalInvoice: (r) => invoices.find((f) => f.id === r.fiscalInvoiceId) ?? null,
    },
  };
  const relModel: Record<string, string> = {
    allocations: "paymentAllocation",
    bankTransaction: "bankTransaction",
    fiscalInvoice: "fiscalInvoice",
  };

  function fieldMatch(value: unknown, cond: unknown): boolean {
    if (cond === null || typeof cond !== "object" || cond instanceof Date || isDecimal(cond)) {
      return eq(value, cond);
    }
    const c = cond as Record<string, unknown>;
    if ("equals" in c && !eq(value, c.equals)) return false;
    if ("in" in c && !(c.in as unknown[]).some((v) => eq(value, v))) return false;
    if ("notIn" in c && (c.notIn as unknown[]).some((v) => eq(value, v))) return false;
    if ("not" in c) {
      if (c.not === null) {
        if (value == null) return false;
      } else if (typeof c.not === "object" && !(c.not instanceof Date) && !isDecimal(c.not)) {
        if (fieldMatch(value, c.not)) return false;
      } else if (value == null || eq(value, c.not)) {
        return false;
      }
    }
    if ("gte" in c && (value == null || cmp(value, c.gte) < 0)) return false;
    if ("lte" in c && (value == null || cmp(value, c.lte) > 0)) return false;
    if ("gt" in c && (value == null || cmp(value, c.gt) <= 0)) return false;
    if ("lt" in c && (value == null || cmp(value, c.lt) >= 0)) return false;
    if ("contains" in c) {
      if (value == null) return false;
      const insensitive = c.mode === "insensitive";
      const hay = insensitive ? String(value).toLowerCase() : String(value);
      const needle = insensitive ? String(c.contains).toLowerCase() : String(c.contains);
      if (!hay.includes(needle)) return false;
    }
    return true;
  }

  function matches(model: string, row: Row, where: Where | undefined): boolean {
    if (!where) return true;
    for (const [key, cond] of Object.entries(where)) {
      if (cond === undefined) continue;
      if (key === "AND") {
        const list = Array.isArray(cond) ? cond : [cond];
        if (!list.every((w) => matches(model, row, w as Where))) return false;
        continue;
      }
      if (key === "OR") {
        if (!(cond as Where[]).some((w) => matches(model, row, w))) return false;
        continue;
      }
      if (key === "NOT") {
        const list = Array.isArray(cond) ? cond : [cond];
        if (list.some((w) => matches(model, row, w as Where))) return false;
        continue;
      }
      const rel = relations[model]?.[key];
      if (rel) {
        const target = rel(row);
        const sub = relModel[key];
        const c = cond as Record<string, Where>;
        if (Array.isArray(target)) {
          if (c.none && target.some((t) => matches(sub, t, c.none))) return false;
          if (c.some && !target.some((t) => matches(sub, t, c.some))) return false;
          if (c.every && !target.every((t) => matches(sub, t, c.every))) return false;
        } else if (!target || !matches(sub, target, cond as Where)) {
          return false;
        }
        continue;
      }
      if (!fieldMatch(row[key], cond)) return false;
    }
    return true;
  }

  function project(model: string, row: Row, select?: Row, include?: Row): Row {
    if (!select && !include) return { ...row };
    const out: Row = include ? { ...row } : {};
    const spec = (select ?? include) as Row;
    for (const [key, val] of Object.entries(spec)) {
      if (!val) continue;
      const rel = relations[model]?.[key];
      if (rel) {
        const sub = relModel[key];
        const opts = (val === true ? {} : val) as Row;
        const target = rel(row);
        if (Array.isArray(target)) {
          out[key] = target
            .filter((t) => matches(sub, t, opts.where as Where | undefined))
            .map((t) => project(sub, t, opts.select as Row | undefined, opts.include as Row | undefined));
        } else {
          out[key] = target
            ? project(sub, target, opts.select as Row | undefined, opts.include as Row | undefined)
            : null;
        }
      } else if (select) {
        out[key] = row[key];
      }
    }
    return out;
  }

  function sortRows(rows: Row[], orderBy: unknown): Row[] {
    if (!orderBy) return rows;
    const list = (Array.isArray(orderBy) ? orderBy : [orderBy]) as Row[];
    return [...rows].sort((a, b) => {
      for (const o of list) {
        const [field, dir] = Object.entries(o)[0];
        const d = typeof dir === "string" ? dir : (dir as Row).sort;
        const nulls = typeof dir === "object" ? (dir as Row).nulls : undefined;
        const av = a[field];
        const bv = b[field];
        if (av == null || bv == null) {
          if (av == null && bv == null) continue;
          // Postgres: NULLS LAST for ASC unless asked otherwise.
          const nullsLast = nulls === "last" || (nulls == null && d !== "desc");
          return (av == null ? 1 : -1) * (nullsLast ? 1 : -1);
        }
        const c = cmp(av, bv);
        if (c !== 0) return d === "desc" ? -c : c;
      }
      return 0;
    });
  }

  function sum(rows: Row[], spec: Row | undefined): Row {
    const out: Row = {};
    for (const key of Object.keys(spec ?? {})) {
      const vals = rows.map((r) => r[key]).filter((v) => v != null);
      out[key] = vals.length === 0 ? null : vals.reduce((s: Prisma.Decimal, v) => s.plus(D(v)), D(0));
    }
    return out;
  }

  function modelApi(model: string, store: Row[]) {
    const findWhere = (where?: Where) => store.filter((r) => matches(model, r, where));
    const byUnique = (where: Row): Row | undefined => {
      if (where.id) return store.find((r) => r.id === where.id);
      const pair = where.bankTransactionId_fiscalInvoiceId as Row | undefined;
      if (pair) {
        return store.find(
          (r) => r.bankTransactionId === pair.bankTransactionId && r.fiscalInvoiceId === pair.fiscalInvoiceId,
        );
      }
      return undefined;
    };
    const applyData = (row: Row, data: Row) => {
      for (const [k, v] of Object.entries(data)) {
        if (v === undefined) continue;
        row[k] = (k === "amount" || k === "feeWriteOff" || k === "writtenOffAmount") && v != null ? D(v) : v;
      }
    };
    return {
      findMany: async (args: Row = {}) => {
        let rows = sortRows(findWhere(args.where as Where), args.orderBy);
        if (typeof args.take === "number") rows = rows.slice(0, args.take);
        return rows.map((r) => project(model, r, args.select as Row, args.include as Row));
      },
      findFirst: async (args: Row = {}) => {
        const rows = sortRows(findWhere(args.where as Where), args.orderBy);
        return rows[0] ? project(model, rows[0], args.select as Row, args.include as Row) : null;
      },
      findUnique: async (args: Row) => {
        const r = byUnique(args.where as Row);
        return r ? project(model, r, args.select as Row, args.include as Row) : null;
      },
      findUniqueOrThrow: async (args: Row) => {
        const r = byUnique(args.where as Row);
        if (!r) throw new Error("not found");
        return project(model, r, args.select as Row, args.include as Row);
      },
      count: async (args: Row = {}) => findWhere(args.where as Where).length,
      update: async (args: Row) => {
        const r = byUnique(args.where as Row);
        if (!r) throw new Error(`${model}: record to update not found`);
        applyData(r, args.data as Row);
        return { ...r };
      },
      updateMany: async (args: Row) => {
        const rows = findWhere(args.where as Where);
        for (const r of rows) applyData(r, args.data as Row);
        return { count: rows.length };
      },
      deleteMany: async (args: Row) => {
        const rows = findWhere(args.where as Where);
        for (const r of rows) store.splice(store.indexOf(r), 1);
        return { count: rows.length };
      },
      upsert: async (args: Row) => {
        const r = byUnique(args.where as Row);
        if (r) {
          applyData(r, args.update as Row);
          return { ...r };
        }
        const row: Row = { id: nextId("al"), createdAt: new Date(), feeWriteOff: null, ...(args.create as Row) };
        applyData(row, args.create as Row);
        store.push(row);
        return { ...row };
      },
      aggregate: async (args: Row) => ({ _sum: sum(findWhere(args.where as Where), args._sum as Row) }),
      groupBy: async (args: Row) => {
        const by = (args.by as string[])[0];
        const groups = new Map<unknown, Row[]>();
        for (const r of findWhere(args.where as Where)) {
          groups.set(r[by], [...(groups.get(r[by]) ?? []), r]);
        }
        return [...groups].map(([k, rows]) => ({ [by]: k, _sum: sum(rows, args._sum as Row) }));
      },
    };
  }

  const audit: Row[] = [];
  const db = {
    bankTransaction: modelApi("bankTransaction", transactions),
    fiscalInvoice: modelApi("fiscalInvoice", invoices),
    paymentAllocation: modelApi("paymentAllocation", allocations),
    reconciliationAuditLog: {
      createMany: async ({ data }: { data: Row[] }) => {
        audit.push(...data);
        return { count: data.length };
      },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };

  return { db, transactions, invoices, allocations, audit };
}

"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { fetcher } from "@/lib/swr/fetcher";
import { getBookkeepingLabels } from "@/lib/bookkeeping/labels";
import { BOOKKEEPING_ROUTES as R, firmCardHref } from "@/lib/bookkeeping/nav";
import type { TodayResponse } from "@/lib/bookkeeping/debtBook";
import { isAccountant } from "@/lib/roles";
import ReconciliationPageClient from "../ReconciliationPageClient";
import MoneyWithoutInvoiceList from "./MoneyWithoutInvoiceList";
import { BlockRow, ErrorLine, LoadingBlock, StatTile, TodayBlock, useMoney } from "./ui";

export const TODAY_API = "/api/admin/bookkeeping/today";

/**
 * «Сегодня»: the morning screen. One server call builds every counter; the
 * confirmation queue is embedded with its own actions (same component as before).
 */
export default function TodayPageClient({ role }: { role: string }) {
  const locale = useLanguageStore((s) => s.locale);
  const B = getBookkeepingLabels(locale);
  const T = B.today;
  const money = useMoney(locale);
  const readOnly = isAccountant(role);
  const { data, error, mutate } = useSWR<TodayResponse>(TODAY_API, fetcher, {
    revalidateOnFocus: false,
    keepPreviousData: true,
  });
  /** `?payer=` (from «Деньги без фактуры»): the queue stays open even when nothing waits. */
  const payerMode = Boolean(useSearchParams()?.get("payer"));
  useEffect(() => {
    if (!data || window.location.hash !== "#queue") return;
    window.setTimeout(() => document.getElementById("queue")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
  }, [data]);

  if (error && !data) return <ErrorLine text={B.common.loadError} />;
  if (!data) return <LoadingBlock />;

  const q = data.queue;
  const refresh = () => void mutate();

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
        <Link href={R.clients} className="block">
          <StatTile label={T.header.theyOwe} value={money(data.header.theyOwe)} tone="text-amber-700" />
        </Link>
        <Link href={R.suppliers} className="block">
          <StatTile label={T.header.weOweSuppliers} value={money(data.header.weOweSuppliers)} tone="text-rose-700" />
        </Link>
        <Link href={`${R.clients}#money`} className="block">
          <StatTile
            label={T.header.money}
            value={money(data.header.moneyWithoutInvoice)}
            sub={data.money.count > 0 ? B.common.payments(data.money.count) : null}
            tone="text-sky-700"
          />
        </Link>
      </div>

      {/* 1. Платежи на подтверждение */}
      <TodayBlock
        id="queue"
        title={T.queue.title}
        count={q.count}
        hint={q.count > 0 ? `${T.queue.hint} ${T.queue.counts(q.suggested, q.unmatched)}` : T.queue.hint}
        emptyText={T.queue.empty}
        empty={q.count === 0 && !payerMode}
      >
        <ReconciliationPageClient mode="queue" role={role} onChanged={refresh} />
      </TodayBlock>

      {/* 2. Деньги без фактуры */}
      <TodayBlock
        id="money"
        title={T.money.title}
        count={data.money.count}
        countTone="bg-sky-100 text-sky-800"
        hint={T.money.hint}
        emptyText={T.money.empty}
        empty={data.money.count === 0}
        href={`${R.clients}#money`}
        hrefLabel={T.seeAll}
        aside={<span className="text-sm font-semibold tabular-nums text-sky-700">{money(data.money.total)}</span>}
      >
        <MoneyWithoutInvoiceList items={data.money.items} readOnly={readOnly} onChanged={() => mutate()} />
      </TodayBlock>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {/* 3. Просроченные долги */}
        <TodayBlock
          title={T.overdue.title}
          count={data.overdue.count}
          countTone="bg-rose-100 text-rose-800"
          hint={T.overdue.hint(data.paymentTermDays)}
          emptyText={T.overdue.empty}
          empty={data.overdue.count === 0}
          href={`${R.clients}?filter=overdue`}
          hrefLabel={T.seeAll}
          aside={<span className="text-sm font-semibold tabular-nums text-rose-700">{money(data.overdue.total)}</span>}
        >
          <ul className="-mx-2">
            {data.overdue.items.map((i) => (
              <BlockRow
                key={i.idno}
                href={firmCardHref(i.idno, "clients")}
                title={i.name}
                sub={T.overdue.line(i.days)}
                amount={money(i.overdue)}
                amountTone="text-rose-700"
                amountSub={Math.abs(i.balance - i.overdue) >= 0.005 ? `${B.book.colBalance}: ${money(i.balance)}` : null}
              />
            ))}
          </ul>
        </TodayBlock>

        {/* 4. Проверить ошибки */}
        <TodayBlock
          title={T.checks.title}
          count={data.checks ? data.checks.count : null}
          countTone="bg-orange-100 text-orange-800"
          hint={data.checks ? T.checks.hint : T.checks.notBuilt}
          emptyText={T.checks.empty}
          empty={data.checks !== null && data.checks.count === 0}
          href={R.clientsChecks}
          hrefLabel={T.seeAll}
        >
          {data.checks ? (
            <ul className="-mx-2">
              {data.checks.groups.slice(0, 6).map((g) => (
                <BlockRow
                  key={g.type}
                  href={R.clientsChecks}
                  title={B.checkTypes[g.type]}
                  amount={String(g.count)}
                  amountSub={g.amount > 0 ? money(g.amount) : null}
                />
              ))}
            </ul>
          ) : null}
        </TodayBlock>

        {/* 5. Поставщикам к оплате */}
        <TodayBlock
          title={T.suppliers.title}
          count={data.suppliersToPay ? data.suppliersToPay.count : null}
          countTone="bg-rose-100 text-rose-800"
          hint={T.suppliers.hint}
          emptyText={T.suppliers.empty}
          empty={data.suppliersToPay !== null && data.suppliersToPay.count === 0}
          href={R.suppliers}
          hrefLabel={T.seeAll}
          aside={
            data.suppliersToPay ? (
              <span className="text-sm font-semibold tabular-nums text-rose-700">{money(data.suppliersToPay.total)}</span>
            ) : null
          }
        >
          {data.suppliersToPay ? (
            <ul className="-mx-2">
              {data.suppliersToPay.items.map((i) => (
                <BlockRow
                  key={i.idno || i.name}
                  href={i.idno ? firmCardHref(i.idno, "suppliers", "supplier-match") : R.suppliers}
                  title={i.name}
                  sub={T.suppliers.line(i.ageDays, i.invoices)}
                  amount={money(i.amount)}
                  amountTone="text-rose-700"
                />
              ))}
            </ul>
          ) : null}
        </TodayBlock>

        <div className="space-y-4">
          {/* 6. Закупки к разбору */}
          <TodayBlock
            title={T.purchases.title}
            count={data.purchasesToReview.count}
            hint={`${T.purchases.hint} ${T.purchases.count(data.purchasesToReview.count)}`}
            emptyText={T.purchases.empty}
            empty={data.purchasesToReview.count === 0}
            href={R.suppliersInvoices}
            hrefLabel={T.seeAll}
          />

          {/* 7. Вопросы бухгалтеру */}
          <TodayBlock
            title={T.questions.title}
            count={data.questions.open + data.questions.answered}
            countTone="bg-amber-100 text-amber-800"
            hint={`${T.questions.hint} ${T.questions.counts(data.questions.open, data.questions.answered)}`}
            emptyText={T.questions.empty}
            empty={data.questions.open + data.questions.answered === 0}
            href={R.questions}
            hrefLabel={T.seeAll}
          />
        </div>
      </div>
    </div>
  );
}

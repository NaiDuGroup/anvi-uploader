"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { fetcher } from "@/lib/swr/fetcher";
import { getBookkeepingLabels } from "@/lib/bookkeeping/labels";
import { BOOKKEEPING_ROUTES as R, firmCardHref } from "@/lib/bookkeeping/nav";
import type { TodayOverdueItem, TodayResponse } from "@/lib/bookkeeping/debtBook";
import { getReminderLabels } from "@/lib/bookkeeping/reminderLabels";
import { getSupplierPaymentLabels } from "@/lib/bookkeeping/supplierPaymentLabels";
import { getTelegramBookLabels } from "@/lib/telegramBook/labels";
import { canSendDebtReminders, isAccountant } from "@/lib/roles";
import { cn } from "@/lib/utils";
import ReconciliationPageClient from "../ReconciliationPageClient";
import MoneyWithoutInvoiceList from "./MoneyWithoutInvoiceList";
import { BlockRow, ErrorLine, LoadingBlock, StatTile, TodayBlock, useMoney } from "./ui";
import { ReminderDialog, ReminderState, RemindButton } from "./reminders";

export const TODAY_API = "/api/admin/bookkeeping/today";

/**
 * «Сегодня»: the morning screen. One server call builds every counter; the
 * confirmation queue is embedded with its own actions (same component as before).
 */
export default function TodayPageClient({ role }: { role: string }) {
  const locale = useLanguageStore((s) => s.locale);
  const B = getBookkeepingLabels(locale);
  const T = B.today;
  const SP = getSupplierPaymentLabels(locale);
  const money = useMoney(locale);
  const readOnly = isAccountant(role);
  const RL = getReminderLabels(locale);
  const canRemind = canSendDebtReminders(role);
  const [remindFor, setRemindFor] = useState<{ idno: string; name: string } | null>(null);
  /** «Старые, до …» queue section opened (its list loads only then). */
  const [oldOpen, setOldOpen] = useState(false);
  const { data, error, mutate } = useSWR<TodayResponse>(TODAY_API, fetcher, {
    revalidateOnFocus: false,
    keepPreviousData: true,
  });
  /** «Из Telegram на проверке: N» (own small call: the morning list stays one settlements load). */
  const { data: tg } = useSWR<{ pendingCount: number }>("/api/admin/bookkeeping/telegram?count=1", fetcher, {
    revalidateOnFocus: false,
  });
  const tgPending = tg?.pendingCount ?? 0;
  /** `?payer=` (from «Деньги без фактуры»): the queue stays open even when nothing waits. */
  const payerMode = Boolean(useSearchParams()?.get("payer"));
  useEffect(() => {
    if (!data || window.location.hash !== "#queue") return;
    window.setTimeout(() => document.getElementById("queue")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
  }, [data]);

  if (error && !data) return <ErrorLine text={B.common.loadError} />;
  if (!data) return <LoadingBlock />;

  const q = data.queue;
  const startText = data.settlementsStart ? data.settlementsStart.split("-").reverse().join(".") : "";
  const refresh = () => void mutate();

  return (
    <div className="space-y-4">
      {tgPending > 0 ? (
        <Link
          href={R.docsTelegram}
          className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/60 px-3 py-2 text-sm font-medium text-sky-900 hover:bg-sky-50"
        >
          <span>{getTelegramBookLabels(locale).todayLine(tgPending)}</span>
          <span aria-hidden>→</span>
        </Link>
      ) : null}
      <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
        <Link href={R.clients} className="block">
          <StatTile
            label={T.header.theyOwe}
            value={money(data.header.theyOweCurrent)}
            sub={data.settlementsStart ? B.debtSplit.since(data.settlementsStart) : null}
            extra={[
              data.header.theyOwePrior > 0.005 && B.debtSplit.prior(money(data.header.theyOwePrior)),
              data.header.theyOweUnsigned > 0.005 && B.debtSplit.unsigned(money(data.header.theyOweUnsigned)),
            ]}
            tone="text-amber-700"
          />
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
        empty={q.count === 0 && !q.old && !payerMode}
      >
        <ReconciliationPageClient
          mode="queue"
          role={role}
          onChanged={refresh}
          period={data.settlementsStart ? { since: data.settlementsStart } : undefined}
        />
        {data.settlementsStart && q.old ? (
          <details
            className="mt-3 rounded-lg border border-amber-200 bg-amber-50/40"
            onToggle={(e) => setOldOpen((e.currentTarget as HTMLDetailsElement).open)}
          >
            <summary className="min-h-10 cursor-pointer px-3 py-2 text-sm font-medium text-amber-900 md:min-h-0">
              {T.queue.oldTitle(startText, q.old)}
            </summary>
            <div className="border-t border-amber-200 px-3 pb-3">
              <p className="my-2 text-xs text-amber-900">{T.queue.oldWarning(startText)}</p>
              {/* Loaded only when opened (the queue computes suggestions per row). */}
              {oldOpen ? (
                <ReconciliationPageClient
                  mode="queue"
                  role={role}
                  onChanged={refresh}
                  period={{ before: data.settlementsStart }}
                  confirmWarning={{ title: T.queue.oldConfirmTitle, text: T.queue.oldWarning(startText) }}
                />
              ) : null}
            </div>
          </details>
        ) : null}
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
          emptyText={
            data.overdue.pausedCount > 0 ? `${T.overdue.empty} · ${RL.today.paused(data.overdue.pausedCount)}` : T.overdue.empty
          }
          empty={data.overdue.count === 0}
          href={`${R.clients}?filter=overdue`}
          hrefLabel={T.seeAll}
          aside={<span className="text-sm font-semibold tabular-nums text-rose-700">{money(data.overdue.total)}</span>}
        >
          {data.overdue.items.length > 0 ? (
            <ul className="-mx-2">
              {data.overdue.items.map((i) => (
                <OverdueRow
                  key={i.idno}
                  item={i}
                  sub={T.overdue.line(i.days)}
                  money={money}
                  balanceLabel={B.book.colBalance}
                  remindLabel={canRemind ? RL.remindTitle(i.name) : null}
                  onRemind={() => setRemindFor({ idno: i.idno, name: i.name })}
                />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-500">{RL.today.allReminded}</p>
          )}
          {data.overdue.recent.length > 0 ? (
            <details className="mt-2 border-t border-gray-100 pt-2">
              <summary className="min-h-10 cursor-pointer text-sm font-medium text-gray-600 md:min-h-0">
                {RL.today.recentTitle(data.overdue.recent.length)}
              </summary>
              <ul className="-mx-2 mt-1">
                {data.overdue.recent.map((i) => (
                  <OverdueRow
                    key={i.idno}
                    item={i}
                    sub={T.overdue.line(i.days)}
                    money={money}
                    balanceLabel={B.book.colBalance}
                    remindLabel={canRemind ? RL.remindTitle(i.name) : null}
                    onRemind={() => setRemindFor({ idno: i.idno, name: i.name })}
                    muted
                  />
                ))}
              </ul>
            </details>
          ) : null}
          {data.overdue.pausedCount > 0 ? (
            <p className="mt-2 text-xs text-gray-400">{RL.today.paused(data.overdue.pausedCount)}</p>
          ) : null}
        </TodayBlock>

        {remindFor ? (
          <ReminderDialog
            idno={remindFor.idno}
            name={remindFor.name}
            canSend={canRemind}
            onClose={() => setRemindFor(null)}
            onChanged={refresh}
          />
        ) : null}

        {/* 4. Проверить ошибки */}
        <TodayBlock
          title={T.checks.title}
          count={data.checks ? data.checks.count : null}
          countTone="bg-orange-100 text-orange-800"
          hint={
            data.checks
              ? data.checks.supplierUnpaid
                ? `${T.checks.hint} ${T.checks.withoutUnpaid(data.checks.supplierUnpaid, data.checks.count + data.checks.supplierUnpaid)}`
                : T.checks.hint
              : T.checks.notBuilt
          }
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
          hint={T.suppliers.hint(data.supplierTermDays ?? 30)}
          emptyText={T.suppliers.empty}
          empty={data.suppliersToPay !== null && data.suppliersToPay.count === 0 && !data.supplierOrdersWaiting?.count}
          href={`${R.suppliers}?filter=due`}
          hrefLabel={T.seeAll}
          aside={
            data.suppliersToPay ? (
              <span className="text-sm font-semibold tabular-nums text-rose-700">{money(data.suppliersToPay.total)}</span>
            ) : null
          }
        >
          {data.supplierOrdersWaiting && data.supplierOrdersWaiting.count > 0 ? (
            <Link
              href={R.suppliersOrders}
              className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100"
            >
              <span>{SP.waitingLine(data.supplierOrdersWaiting.count, money(data.supplierOrdersWaiting.total))}</span>
              <span aria-hidden>→</span>
            </Link>
          ) : null}
          {data.suppliersToPay ? (
            <ul className="-mx-2">
              {data.suppliersToPay.items.map((i) => (
                <BlockRow
                  key={i.idno || i.name}
                  href={i.idno ? `${R.suppliers}?filter=due&q=${encodeURIComponent(i.idno)}` : R.suppliers}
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
          {/* 6. Оплаты поставщикам на подтверждение */}
          {data.supplierPayments ? (
            <TodayBlock
              title={T.supplierPayments.title}
              count={data.supplierPayments.count}
              countTone="bg-sky-100 text-sky-800"
              hint={T.supplierPayments.hint}
              emptyText={T.supplierPayments.empty}
              empty={data.supplierPayments.count === 0}
              href={`${R.suppliers}#pending`}
              hrefLabel={T.seeAll}
            />
          ) : null}

          {/* 7. Закупки к разбору */}
          <TodayBlock
            title={T.purchases.title}
            count={data.purchasesToReview.count}
            hint={
              data.purchasesToReview.suppliers !== undefined
                ? T.purchases.bySuppliers(
                    data.purchasesToReview.count,
                    data.purchasesToReview.suppliers,
                    data.purchasesToReview.withoutRule ?? 0,
                  )
                : `${T.purchases.hint} ${T.purchases.count(data.purchasesToReview.count)}`
            }
            emptyText={T.purchases.empty}
            empty={data.purchasesToReview.count === 0}
            href={R.suppliersReview}
            hrefLabel={T.seeAll}
          />

          {/* 8. Вопросы бухгалтеру */}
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

/** «Просроченные долги» row: link to the firm card + «напомнили …» + the bell (super admin). */
function OverdueRow({
  item: i,
  sub,
  money,
  balanceLabel,
  remindLabel,
  onRemind,
  muted = false,
}: {
  item: TodayOverdueItem;
  sub: string;
  money: (n: number) => string;
  balanceLabel: string;
  remindLabel: string | null;
  onRemind: () => void;
  muted?: boolean;
}) {
  return (
    <li className="flex items-start gap-1 rounded-lg hover:bg-gray-50">
      <Link href={firmCardHref(i.idno, "clients")} className="flex min-w-0 flex-1 items-start justify-between gap-3 px-2 py-2">
        <span className="min-w-0">
          <span className={cn("block break-words text-sm font-medium", muted ? "text-gray-600" : "text-gray-900")}>{i.name}</span>
          {sub ? <span className="block text-xs text-gray-500">{sub}</span> : null}
          <ReminderState last={i.lastReminder} showNever={!muted} className="mt-0.5" />
        </span>
        <span className="shrink-0 text-right">
          <span className={cn("block whitespace-nowrap text-sm font-semibold tabular-nums", muted ? "text-rose-600/80" : "text-rose-700")}>
            {money(i.overdue)}
          </span>
          {Math.abs(i.balance - i.overdue) >= 0.005 ? (
            <span className="block whitespace-nowrap text-xs text-gray-500">
              {balanceLabel}: {money(i.balance)}
            </span>
          ) : null}
        </span>
      </Link>
      {remindLabel ? <RemindButton compact label={remindLabel} onClick={onRemind} className="mt-1.5 shrink-0" /> : null}
    </li>
  );
}

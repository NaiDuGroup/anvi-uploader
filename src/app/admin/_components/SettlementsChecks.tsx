"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, ArrowRight, Check, ChevronDown, HelpCircle, Loader2, MessageCircleQuestion, RotateCcw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { formatShortDate } from "@/lib/reconciliation/labels";
import { getAccountantQuestionLabels } from "@/lib/accountantQuestions/labels";
import type { AccountantQuestionDto } from "@/lib/accountantQuestions/types";
import type { SettlementExtraLabels } from "@/lib/settlements/checkLabels";
import { groupChecksByFirm, openQuestionIdnos, type FirmCheckGroup } from "@/lib/settlements/simple";
import { questionDraft, type SimpleLabels } from "@/lib/settlements/simpleLabels";
import { CHECK_TYPES, type CheckSignal, type CheckType, type SettlementChecks } from "@/lib/settlements/types";
import { cn } from "@/lib/utils";
import { QuestionFormDialog, type QuestionPrefill } from "./accountantQuestions/QuestionDialogs";

const TYPE_TONE: Record<CheckType, string> = {
  duplicate_sale: "bg-orange-50 text-orange-800 ring-orange-200",
  payment_without_invoice: "bg-sky-50 text-sky-800 ring-sky-200",
  supplier_overpaid: "bg-violet-50 text-violet-800 ring-violet-200",
  duplicate_payment: "bg-rose-50 text-rose-800 ring-rose-200",
  supplier_unpaid: "bg-amber-50 text-amber-800 ring-amber-200",
  payment_unmatched: "bg-amber-50 text-amber-800 ring-amber-200",
  card_unattributed: "bg-gray-100 text-gray-700 ring-gray-200",
  low_confidence_sales: "bg-gray-100 text-gray-700 ring-gray-200",
  vat_anomaly: "bg-rose-50 text-rose-800 ring-rose-200",
  receipt_and_bank: "bg-rose-50 text-rose-800 ring-rose-200",
  over_allocated: "bg-rose-50 text-rose-800 ring-rose-200",
  stale_link: "bg-amber-50 text-amber-800 ring-amber-200",
  receipt_early: "bg-amber-50 text-amber-800 ring-amber-200",
  receipt_shared: "bg-amber-50 text-amber-800 ring-amber-200",
  paper_like_efactura: "bg-rose-50 text-rose-800 ring-rose-200",
};

/** Firm cards per page («Показать ещё»). */
const STEP = 30;

/** Where the primary button of a signal leads (null = card payments button or nothing). */
export function primaryHref(s: CheckSignal): string | null {
  if (s.type === "card_unattributed") return null;
  if (s.type === "low_confidence_sales") {
    // The firm card: its invoices with the matched payments (the old sales-only act is gone).
    return s.idno ? `/admin/bookkeeping/settlements/${encodeURIComponent(s.idno)}#ledger` : "/admin/bookkeeping/today";
  }
  if (!s.idno) return null;
  const base = `/admin/bookkeeping/settlements/${encodeURIComponent(s.idno)}`;
  switch (s.type) {
    case "supplier_unpaid":
    case "payment_unmatched":
    case "duplicate_payment":
    case "receipt_and_bank":
    case "over_allocated":
    case "stale_link":
    case "paper_like_efactura":
      return `${base}#supplier-match`;
    default:
      return `${base}#ledger`;
  }
}

const BTN =
  "inline-flex h-10 items-center justify-center gap-1 rounded-md px-3 text-xs font-medium md:h-8";

export default function SettlementsChecks({
  checks,
  X,
  S,
  money,
  questions,
  readOnly,
  canAsk,
  onChanged,
  onOpenCardPayments,
}: {
  checks: SettlementChecks | null | undefined;
  X: SettlementExtraLabels;
  S: SimpleLabels;
  money: (n: number) => string;
  /** Open + answered accountant questions (null while loading). */
  questions: AccountantQuestionDto[] | null;
  /** Accountant: read-only, no write buttons. */
  readOnly: boolean;
  canAsk: boolean;
  onChanged: () => Promise<unknown> | void;
  onOpenCardPayments: () => void;
}) {
  const C = X.checks;
  const locale = useLanguageStore((s) => s.locale);
  const QL = getAccountantQuestionLabels(locale);
  const [type, setType] = useState<CheckType | "all">("all");
  const [showDismissed, setShowDismissed] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [limit, setLimit] = useState(STEP);
  const [asking, setAsking] = useState<QuestionPrefill | null>(null);

  const signals = useMemo(() => checks?.signals ?? [], [checks]);
  const active = useMemo(() => signals.filter((s) => !s.dismissal), [signals]);
  const dismissedCount = signals.length - active.length;
  const pool = showDismissed ? signals : active;
  const counts = useMemo(() => {
    const out = new Map<string, number>();
    for (const s of pool) out.set(s.type, (out.get(s.type) ?? 0) + 1);
    return out;
  }, [pool]);
  const visible = useMemo(() => pool.filter((s) => type === "all" || s.type === type), [pool, type]);
  const asked = useMemo(() => openQuestionIdnos(questions ?? []), [questions]);
  const groups = useMemo(() => groupChecksByFirm(visible, asked), [visible, asked]);
  const firmCount = groups.active.length + groups.withAccountant.length;

  async function send(method: "POST" | "DELETE", s: CheckSignal, withNote?: string) {
    setBusy(s.key);
    try {
      const res = await fetch("/api/admin/settlements/checks/dismiss", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: s.key, note: withNote, idno: s.idno, amount: s.amount }),
      });
      if (!res.ok) throw new Error(String(res.status));
      // Keep the row busy until the list shows the new state (else it looks unsaved for seconds).
      await onChanged();
      setEditing(null);
      setNote("");
    } catch {
      toast.error(C.error);
    } finally {
      setBusy(null);
    }
  }

  async function runMatching() {
    setBusy("run");
    let cursor: string | null = null;
    let suggested = 0;
    let confirmed = 0;
    try {
      for (let guard = 0; guard < 50; guard++) {
        const res: Response = await fetch("/api/admin/settlements/supplier-match/auto", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cursor ? { cursor } : {}),
        });
        if (!res.ok) throw new Error(String(res.status));
        const r = (await res.json()) as {
          total: number;
          remaining: number;
          nextCursor: string | null;
          suggested: number;
          confirmed: number;
        };
        suggested += r.suggested;
        confirmed += r.confirmed;
        setProgress({ done: r.total - r.remaining, total: r.total });
        if (!r.nextCursor || r.remaining <= 0) break;
        cursor = r.nextCursor;
      }
      await onChanged();
      toast.success(C.runDone(suggested, confirmed));
    } catch {
      toast.error(C.error);
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  function ask(g: FirmCheckGroup) {
    const draft = questionDraft(
      g,
      S,
      (t) => C.types[t],
      (s) => C.text(s, money, formatShortDate),
    );
    setAsking({
      counterpartyIdno: g.idno,
      counterpartyName: g.name,
      amount: g.atStake || null,
      ...draft,
    });
  }

  if (!checks) {
    return <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{C.unavailable}</p>;
  }

  const cardProps = {
    C,
    S,
    money,
    readOnly,
    canAsk,
    busy,
    editing,
    note,
    setNote,
    setEditing,
    send,
    onAsk: ask,
    onOpenCardPayments,
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-base font-semibold text-gray-900">{S.checks.firmsAndIssues(firmCount, visible.length)}</p>
          <button
            type="button"
            onClick={() => setHelpOpen(!helpOpen)}
            aria-expanded={helpOpen}
            className="inline-flex min-h-10 items-center gap-1 text-sm text-gray-600 hover:text-gray-900 md:min-h-0"
          >
            <HelpCircle className="h-4 w-4" />
            {S.checks.helpTitle}
            <ChevronDown className={cn("h-4 w-4 transition", helpOpen && "rotate-180")} />
          </button>
          {helpOpen ? (
            <p className="max-w-3xl rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">{S.checks.help}</p>
          ) : null}
        </div>
        {!readOnly ? (
          <Button size="sm" variant="outline" className="h-10 w-full gap-1.5 self-start sm:w-auto md:h-9" onClick={runMatching} disabled={busy !== null}>
            {busy === "run" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {progress ? C.running(progress.done, progress.total) : C.runMatching}
          </Button>
        ) : null}
      </div>

      {!checks.matchingRan ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{C.matchingNotRun}</span>
        </div>
      ) : null}

      <div className="-mx-1 flex gap-1 overflow-x-auto pb-1 md:flex-wrap md:overflow-visible md:pb-0">
        {(["all", ...CHECK_TYPES] as const).map((t) => {
          const n = t === "all" ? pool.length : counts.get(t) ?? 0;
          if (t !== "all" && n === 0) return null;
          return (
            <button
              key={t}
              type="button"
              title={t === "all" ? undefined : S.checks.meaning[t]}
              onClick={() => {
                setType(t);
                setLimit(STEP);
              }}
              className={cn(
                "mx-0.5 min-h-10 shrink-0 whitespace-nowrap rounded-full px-3 py-2 text-xs font-medium ring-1 transition md:min-h-0 md:py-1",
                type === t ? "bg-gray-900 text-white ring-gray-900" : "bg-white text-gray-600 ring-gray-200 hover:text-gray-900",
              )}
            >
              {t === "all" ? C.allTypes : S.checks.chips[t]} <span className="opacity-60">{n}</span>
            </button>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <p className="py-10 text-center text-sm text-gray-500">{signals.length === 0 ? C.emptyAll : C.empty}</p>
      ) : (
        <>
          <ul className="space-y-3">
            {groups.active.slice(0, limit).map((g) => (
              <FirmCard key={g.idno ?? "_"} g={g} asked={false} {...cardProps} />
            ))}
          </ul>
          {groups.active.length > limit ? (
            <Button variant="outline" className="h-10 w-full md:w-auto" onClick={() => setLimit(limit + STEP)}>
              {S.who.showMore(Math.min(STEP, groups.active.length - limit))}
            </Button>
          ) : null}

          {groups.withAccountant.length > 0 ? (
            <details className="group rounded-xl border border-gray-200 bg-gray-50/60">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-3 text-sm font-medium text-gray-700">
                <ChevronDown className="h-4 w-4 transition group-open:rotate-180" />
                <MessageCircleQuestion className="h-4 w-4 text-amber-700" />
                {S.checks.withAccountant(groups.withAccountant.length)}
              </summary>
              <ul className="space-y-3 px-2 pb-2 sm:px-3 sm:pb-3">
                {groups.withAccountant.map((g) => (
                  <FirmCard key={g.idno ?? "_"} g={g} asked {...cardProps} />
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}

      {dismissedCount > 0 ? (
        <div className="flex justify-center">
          <button
            type="button"
            className="min-h-10 text-xs text-gray-500 underline hover:text-gray-900 md:min-h-0"
            onClick={() => setShowDismissed(!showDismissed)}
          >
            {showDismissed ? C.hideDismissed : C.showDismissed(dismissedCount)}
          </button>
        </div>
      ) : null}

      <QuestionFormDialog open={asking !== null} L={QL} prefill={asking ?? undefined} onClose={() => setAsking(null)} />
    </div>
  );
}

function FirmCard({
  g,
  asked,
  C,
  S,
  money,
  readOnly,
  canAsk,
  busy,
  editing,
  note,
  setNote,
  setEditing,
  send,
  onAsk,
  onOpenCardPayments,
}: {
  g: FirmCheckGroup;
  asked: boolean;
  C: SettlementExtraLabels["checks"];
  S: SimpleLabels;
  money: (n: number) => string;
  readOnly: boolean;
  canAsk: boolean;
  busy: string | null;
  editing: string | null;
  note: string;
  setNote: (v: string) => void;
  setEditing: (k: string | null) => void;
  send: (method: "POST" | "DELETE", s: CheckSignal, note?: string) => Promise<void>;
  onAsk: (g: FirmCheckGroup) => void;
  onOpenCardPayments: () => void;
}) {
  const cardHref = g.idno ? `/admin/bookkeeping/settlements/${encodeURIComponent(g.idno)}` : null;
  /** «Что это значит / Что сделать» once per type in a card. */
  const explained = new Set<CheckType>();
  return (
    <li className="rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="flex flex-col gap-2 border-b border-gray-100 px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:px-4">
        <div className="min-w-0">
          {cardHref ? (
            <Link href={cardHref} className="inline-flex min-h-10 items-center break-words text-sm font-semibold text-gray-900 hover:underline md:min-h-0">
              {g.name ?? g.idno}
            </Link>
          ) : (
            <span className="text-sm font-semibold text-gray-900">{S.checks.noFirm}</span>
          )}
          <div className="text-xs text-gray-500">
            {g.idno && g.name ? `${g.idno} · ` : ""}
            {S.checks.issues(g.signals.length)} · {S.checks.atStake(money(g.atStake))}
          </div>
        </div>
        {asked && cardHref ? (
          <Link href={`${cardHref}#questions`} className={cn(BTN, "border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100")}>
            <MessageCircleQuestion className="h-3.5 w-3.5" />
            {S.checks.openQuestion}
          </Link>
        ) : canAsk && !readOnly ? (
          <Button variant="outline" size="sm" className="h-10 gap-1 text-xs md:h-8" onClick={() => onAsk(g)}>
            <MessageCircleQuestion className="h-3.5 w-3.5" />
            {S.checks.ask}
          </Button>
        ) : null}
      </div>
      <ul className="divide-y divide-gray-100">
        {g.signals.map((s) => {
          const first = !explained.has(s.type);
          explained.add(s.type);
          return (
            <IssueRow
              key={s.key}
              s={s}
              explain={first}
              C={C}
              S={S}
              money={money}
              readOnly={readOnly}
              busy={busy}
              isEditing={editing === s.key}
              note={note}
              setNote={setNote}
              setEditing={setEditing}
              send={send}
              onOpenCardPayments={onOpenCardPayments}
            />
          );
        })}
      </ul>
    </li>
  );
}

function IssueRow({
  s,
  explain,
  C,
  S,
  money,
  readOnly,
  busy,
  isEditing,
  note,
  setNote,
  setEditing,
  send,
  onOpenCardPayments,
}: {
  s: CheckSignal;
  explain: boolean;
  C: SettlementExtraLabels["checks"];
  S: SimpleLabels;
  money: (n: number) => string;
  readOnly: boolean;
  busy: string | null;
  isEditing: boolean;
  note: string;
  setNote: (v: string) => void;
  setEditing: (k: string | null) => void;
  send: (method: "POST" | "DELETE", s: CheckSignal, note?: string) => Promise<void>;
  onOpenCardPayments: () => void;
}) {
  const href = primaryHref(s);
  const primaryCls = cn(BTN, "bg-sky-600 text-white hover:bg-sky-700");
  return (
    <li className={cn("space-y-2 px-3 py-3 sm:px-4", s.dismissal && "opacity-70")}>
      <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        <div className="min-w-0 space-y-1">
          <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1", TYPE_TONE[s.type])}>
            {S.checks.chips[s.type]}
          </span>
          <p className="text-sm text-gray-800">{C.text(s, money, formatShortDate)}</p>
        </div>
        <div className="flex shrink-0 items-baseline justify-between gap-2 sm:block sm:text-right">
          <div className="text-sm font-semibold tabular-nums text-gray-900">{money(s.amount)}</div>
          {s.date ? <div className="text-xs text-gray-500">{formatShortDate(s.date)}</div> : null}
        </div>
      </div>

      {explain ? (
        <dl className="grid grid-cols-1 gap-1 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-700 sm:grid-cols-[auto_1fr] sm:gap-x-3">
          <dt className="font-medium text-gray-500">{S.checks.meaningLabel}</dt>
          <dd>{S.checks.meaning[s.type]}</dd>
          <dt className="font-medium text-gray-500">{S.checks.todoLabel}</dt>
          <dd>{S.checks.todo[s.type]}</dd>
        </dl>
      ) : null}

      {s.dismissal ? (
        <p className="text-xs text-gray-500">{C.dismissedBy(s.dismissal.by, formatShortDate(s.dismissal.at), s.dismissal.note)}</p>
      ) : null}

      <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center">
        {href ? (
          <Link href={href} className={primaryCls}>
            {S.checks.primary[s.type]}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        ) : s.type === "card_unattributed" ? (
          <button type="button" onClick={onOpenCardPayments} className={primaryCls}>
            {S.checks.primary[s.type]}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        ) : null}
        {readOnly ? null : s.dismissal ? (
          <Button size="sm" variant="ghost" className="h-10 gap-1 text-xs text-gray-600 md:h-8" disabled={busy !== null} onClick={() => send("DELETE", s)}>
            {busy === s.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
            {C.restore}
          </Button>
        ) : !isEditing ? (
          <Button
            size="sm"
            variant="ghost"
            className="h-10 gap-1 text-xs text-gray-600 md:h-8"
            title={C.dismissTitle}
            onClick={() => {
              setEditing(s.key);
              setNote("");
            }}
          >
            <Check className="h-3.5 w-3.5" />
            {C.dismiss}
          </Button>
        ) : null}
      </div>

      {isEditing && !readOnly ? (
        <div className="flex flex-col gap-2 border-t border-gray-100 pt-2 sm:flex-row sm:items-center">
          <Input
            autoFocus
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
            placeholder={C.notePlaceholder}
            aria-label={C.note}
            className="h-10 text-xs sm:flex-1 md:h-8"
            onKeyDown={(e) => {
              if (e.key === "Enter") void send("POST", s, note);
            }}
          />
          <div className="flex gap-1.5">
            <Button size="sm" className="h-10 flex-1 text-xs md:h-8 md:flex-none" disabled={busy !== null} onClick={() => send("POST", s, note)}>
              {busy === s.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {C.dismiss}
            </Button>
            <Button size="sm" variant="outline" className="h-10 flex-1 text-xs md:h-8 md:flex-none" onClick={() => setEditing(null)}>
              {C.cancel}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

"use client";

import { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { getAccountantQuestionLabels, QUESTION_FILTERS, type QuestionFilter } from "@/lib/accountantQuestions/labels";
import { canManageAccountantQuestions, isAccountant } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { QuestionCard } from "./QuestionCard";
import { QuestionFormDialog } from "./QuestionDialogs";
import { useAccountantQuestionCounts, useAccountantQuestions } from "./questionsApi";

/** «Бухгалтерия → Вопросы бухгалтеру». */
export default function AccountantQuestionsPageClient({ role }: { role: string }) {
  const locale = useLanguageStore((s) => s.locale);
  const L = getAccountantQuestionLabels(locale);
  const accountant = isAccountant(role);
  const canManage = canManageAccountantQuestions(role);
  // Starts on the open questions; the owner goes to «Отвечены» only when answers wait there
  // (never onto an empty «Отвечены (0)» while questions are open).
  const [filter, setFilterState] = useState<QuestionFilter>("open");
  const [picked, setPicked] = useState(false);
  const setFilter = (f: QuestionFilter) => {
    setPicked(true);
    setFilterState(f);
  };
  const { data: summary } = useAccountantQuestionCounts(!accountant);
  const answeredWaiting = summary?.counts.answered ?? 0;
  if (!accountant && !picked && answeredWaiting > 0 && filter === "open") {
    // Adjusted while rendering (no effect): once, before the user picks a tab.
    setPicked(true);
    setFilterState("answered");
  }
  const [creating, setCreating] = useState(false);
  const { data, error, isLoading } = useAccountantQuestions(filter);
  const counts = data?.counts;

  const chipCount = (f: QuestionFilter): number | null => {
    if (!counts) return null;
    if (f === "all") return counts.open + counts.answered + counts.done + counts.cancelled;
    return counts[f];
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-bold tracking-tight text-gray-900">{L.title}</h2>
          <p className="mt-0.5 text-sm text-gray-500">{accountant ? L.hintAccountant : L.hintOwner}</p>
        </div>
        {canManage ? (
          <Button className="h-11 w-full shrink-0 sm:h-9 sm:w-auto" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            {L.newQuestion}
          </Button>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap" role="tablist" aria-label={L.title}>
        {QUESTION_FILTERS.map((f) => {
          const active = filter === f;
          const n = chipCount(f);
          return (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(f)}
              className={cn(
                "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
                active
                  ? "border-amber-400 bg-amber-50 text-amber-900"
                  : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50",
              )}
            >
              {L.filters[f]}
              {n != null ? <span className="tabular-nums text-xs text-gray-500">{n}</span> : null}
            </button>
          );
        })}
      </div>

      {error && !data ? (
        <p className="rounded-lg border border-gray-200 bg-white px-3 py-6 text-center text-sm text-gray-500">{L.loadError}</p>
      ) : null}
      {isLoading && !data ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
        </div>
      ) : null}
      {data && data.questions.length === 0 ? (
        <p className="rounded-lg border border-dashed border-gray-200 bg-white px-3 py-10 text-center text-sm text-gray-500">
          {L.empty}
        </p>
      ) : null}

      {data && data.questions.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {data.questions.map((q) => (
            <QuestionCard key={q.id} q={q} L={L} locale={locale} isAccountantUser={accountant} canManage={canManage} />
          ))}
        </div>
      ) : null}

      <QuestionFormDialog open={creating} L={L} onClose={() => setCreating(false)} />
    </div>
  );
}

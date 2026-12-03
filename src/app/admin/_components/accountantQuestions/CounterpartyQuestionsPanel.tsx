"use client";

import { useState } from "react";
import { MessageCircleQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { getAccountantQuestionLabels } from "@/lib/accountantQuestions/labels";
import { canManageAccountantQuestions, isAccountant } from "@/lib/roles";
import { QuestionCard } from "./QuestionCard";
import { QuestionFormDialog } from "./QuestionDialogs";
import { useAccountantQuestions } from "./questionsApi";

/** Settlement card: this counterparty's open / answered questions + «Спросить бухгалтера». */
export default function CounterpartyQuestionsPanel({
  idno,
  name,
  role,
}: {
  idno: string;
  name: string | null;
  role: string;
}) {
  const locale = useLanguageStore((s) => s.locale);
  const L = getAccountantQuestionLabels(locale);
  const canManage = canManageAccountantQuestions(role);
  const accountant = isAccountant(role);
  const [creating, setCreating] = useState(false);
  const { data } = useAccountantQuestions("active", idno);
  const questions = data?.questions ?? [];

  if (!canManage && questions.length === 0) return null;

  return (
    <section id="questions" className="scroll-mt-4 space-y-3 rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900">
          <MessageCircleQuestion className="h-4 w-4 text-amber-700" />
          {L.counterpartyQuestions}
          {questions.length > 0 ? <span className="tabular-nums text-gray-500">· {questions.length}</span> : null}
        </h3>
        {canManage ? (
          <Button variant="outline" className="h-11 w-full sm:h-9 sm:w-auto" onClick={() => setCreating(true)}>
            <MessageCircleQuestion className="h-4 w-4" />
            {L.askAccountant}
          </Button>
        ) : null}
      </div>
      {data && questions.length === 0 ? <p className="text-sm text-gray-500">{L.noCounterpartyQuestions}</p> : null}
      {questions.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {questions.map((q) => (
            <QuestionCard
              key={q.id}
              q={q}
              L={L}
              locale={locale}
              isAccountantUser={accountant}
              canManage={canManage}
              showCounterpartyLink={false}
            />
          ))}
        </div>
      ) : null}
      <QuestionFormDialog
        open={creating}
        L={L}
        prefill={{ counterpartyIdno: idno, counterpartyName: name }}
        onClose={() => setCreating(false)}
      />
    </section>
  );
}

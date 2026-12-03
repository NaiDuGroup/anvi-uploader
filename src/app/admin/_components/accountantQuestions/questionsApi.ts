"use client";

import useSWR, { mutate as globalMutate } from "swr";
import { fetcher } from "@/lib/swr/fetcher";
import type { AccountantQuestionsListResponse } from "@/lib/accountantQuestions/types";
import type { QuestionFilter } from "@/lib/accountantQuestions/labels";

export const QUESTIONS_API = "/api/admin/accountant-questions";

export function questionsKey(filter: QuestionFilter | "active", idno?: string | null): string {
  const p = new URLSearchParams();
  p.set("status", filter === "active" ? "open,answered" : filter);
  if (idno) p.set("idno", idno);
  return `${QUESTIONS_API}?${p.toString()}`;
}

export const QUESTIONS_SUMMARY_KEY = `${QUESTIONS_API}?summary=1`;

export function useAccountantQuestions(filter: QuestionFilter | "active", idno?: string | null) {
  return useSWR<AccountantQuestionsListResponse>(questionsKey(filter, idno), fetcher, {
    revalidateOnFocus: true,
    keepPreviousData: true,
  });
}

/** Nav badge counts (all statuses, no list). */
export function useAccountantQuestionCounts(enabled: boolean) {
  return useSWR<AccountantQuestionsListResponse>(enabled ? QUESTIONS_SUMMARY_KEY : null, fetcher, {
    revalidateOnFocus: true,
    refreshInterval: 120_000,
  });
}

/** After any write: refresh every question list + the badge. */
export function revalidateQuestions(): Promise<unknown> {
  return globalMutate((key) => typeof key === "string" && key.startsWith(QUESTIONS_API));
}

/** JSON request; resolves to the parsed body or null on failure (the global API toasts explain errors). */
export async function sendJson<T>(url: string, method: "POST" | "PATCH", body: unknown): Promise<T | null> {
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

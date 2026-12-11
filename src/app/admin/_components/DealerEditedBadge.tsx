"use client";

import { Pencil } from "lucide-react";
import type { TranslationDictionary } from "@/lib/i18n";

/** «11.12» + «12:57» (local time; shown as «11.12 12:57», no comma). */
function formatEditedWhen(at: string): { date: string; time: string } {
  const d = new Date(at);
  return {
    date: d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" }),
    time: d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }),
  };
}

/**
 * «Дилер изменил 11.12 12:57»: the dealer changed positions / files of the
 * order from the cabinet (`Order.dealerEditedAt`). Shown on the staff orders
 * list and the workshop board. There is no tracking of staff downloads, so
 * this marker is the only hint that an already downloaded file may be stale.
 * Wraps inside narrow cells (orders table first column). «11.12 12:57» stays on
 * one line whenever it fits; only a cell narrower than that puts the time on the
 * next line (never splits «11.12» or «12:57» themselves).
 */
export function DealerEditedBadge({ at, t }: { at: string; t: TranslationDictionary }) {
  const { date, time } = formatEditedWhen(at);
  const prefix = t.dealerOrder.adminEditedBadgePrefix;
  const label = `${prefix} ${date} ${time}`;
  return (
    <span
      data-testid="dealer-edited-badge"
      className="inline-flex max-w-full items-start gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-left text-[10px] font-semibold leading-tight text-amber-900 ring-1 ring-inset ring-amber-300"
      title={label}
    >
      <Pencil className="mt-px h-3 w-3 shrink-0" aria-hidden />
      <span className="min-w-0 break-words">
        {prefix}{" "}
        <span className="whitespace-nowrap">{date}</span> <span className="whitespace-nowrap">{time}</span>
      </span>
    </span>
  );
}

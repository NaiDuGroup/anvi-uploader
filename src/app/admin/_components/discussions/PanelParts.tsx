"use client";

import type { ReactNode } from "react";
import { Bell, ChevronLeft, Plus, X, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { RecipientChip } from "@/lib/comments/audience";
import type { MentionCandidate } from "@/lib/comments/mentions";

/** Parts shared by the two conversations of an order (internal comments, client chat). */

/**
 * Header of a conversation. Wide: «#11702 · Комментарии  видят только
 * сотрудники  ×». Phone: «‹ #11702 · Кафе Лаванда» with who sees it below.
 */
export function PanelHeader({
  Icon,
  iconClassName,
  className,
  orderNumber,
  name,
  clientName,
  strip,
  stripTestId,
  stripClassName,
  stacked,
  onClose,
  t,
}: {
  Icon: LucideIcon;
  iconClassName?: string;
  className?: string;
  orderNumber: number | null;
  /** «Комментарии» / «Чат с клиентом». */
  name: string;
  clientName: string | null;
  /** Who sees this conversation. */
  strip: string;
  stripTestId: string;
  stripClassName?: string;
  stacked: boolean;
  /** Absent = the panel is a column of the page. */
  onClose?: () => void;
  t: TranslationDictionary;
}) {
  const number = orderNumber ? `#${String(orderNumber).padStart(4, "0")}` : "…";
  return (
    <div className={cn("flex min-h-14 items-center gap-2 border-b border-gray-200 py-2", stacked && onClose ? "pl-1.5 pr-3" : "px-4", className)}>
      {stacked && onClose ? (
        <button
          type="button"
          onClick={onClose}
          aria-label={t.inbox.back}
          data-testid="discussion-close"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-gray-900 hover:bg-black/5"
        >
          <ChevronLeft className="h-6 w-6" aria-hidden />
        </button>
      ) : null}
      <div className={cn("min-w-0 flex-1", stacked ? "" : "flex flex-wrap items-center gap-x-2")}>
        <h2 className="flex min-w-0 items-center gap-2 text-[15px] font-bold text-gray-900">
          {stacked ? null : <Icon className={cn("h-5 w-5 shrink-0", iconClassName)} aria-hidden />}
          <span className="truncate">
            {number} · {stacked && clientName ? clientName : name}
          </span>
        </h2>
        <p className={cn("flex items-center gap-1 text-xs text-gray-600", stripClassName)} data-testid={stripTestId}>
          {stacked ? <Icon className={cn("h-3.5 w-3.5 shrink-0", iconClassName)} aria-hidden /> : null}
          {stacked && clientName ? `${name} · ` : ""}
          {strip}
        </p>
      </div>
      {!stacked && onClose ? (
        <button
          type="button"
          onClick={onClose}
          aria-label={t.orderPanel.close}
          title={t.orderPanel.close}
          data-testid="discussion-close"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900"
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

/** «—— Новое ——» above the first message the reader has not seen. */
export function NewDivider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2.5 text-[11px] font-semibold text-red-700" role="separator" aria-label={label} data-testid="new-messages-divider">
      <span className="h-px flex-1 bg-red-200" aria-hidden />
      {label}
      <span className="h-px flex-1 bg-red-200" aria-hidden />
    </div>
  );
}

/** The reader's watermarks before this visit: of the whole conversation, and of line threads read on their own. */
export type ReadBefore = { order: string | null; lines?: Readonly<Record<string, string>> };

/** Id of the first message the reader has not seen before this visit, not their own (never been here: no divider). */
export function firstNewId(
  messages: readonly { id: string; createdAt: string; isOwn: boolean; orderLineId?: string | null }[],
  before: ReadBefore | null,
): string | null {
  const lines = before?.lines ?? {};
  if (!before || (!before.order && Object.keys(lines).length === 0)) return null;
  const isNew = (m: { createdAt: string; orderLineId?: string | null }) =>
    m.createdAt > (before.order ?? "") && m.createdAt > ((m.orderLineId && lines[m.orderLineId]) || "");
  return messages.find((m) => !m.isOwn && isNew(m))?.id ?? null;
}

/** «Получат: Виктор · цех  + отметить» — who is notified if the message goes now. */
export function RecipientsLine({
  chips,
  onAdd,
  t,
  className,
}: {
  chips: RecipientChip<MentionCandidate>[];
  onAdd: () => void;
  t: TranslationDictionary;
  className?: string;
}) {
  const i = t.inbox;
  const label = (c: RecipientChip<MentionCandidate>): ReactNode => {
    switch (c.kind) {
      case "allAdmins":
        return i.recipientsAllAdmins(c.count);
      case "workshop":
        return i.recipientsWorkshop(c.count);
      case "more":
        return i.recipientsMore(c.count);
      case "user":
        return c.user.role === "workshop" ? `${c.user.name} · ${i.roleShort(c.user.role)}` : c.user.name;
    }
  };
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5 text-xs text-gray-600", className)} data-testid="recipients-line">
      <Bell className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {chips.length === 0 ? (
        <span className="font-medium text-amber-800">{i.recipientsNone}</span>
      ) : (
        <>
          <span>{i.recipients}:</span>
          {chips.map((c) => (
            <span
              key={c.kind === "user" ? c.user.id : c.kind}
              title={c.kind === "user" ? undefined : c.users.map((u) => u.name).join(", ")}
              className="max-w-[12rem] truncate rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700"
            >
              {label(c)}
            </span>
          ))}
        </>
      )}
      <button
        type="button"
        // Keep the caret in the message.
        onMouseDown={(e) => e.preventDefault()}
        onClick={onAdd}
        data-testid="recipients-add"
        className="inline-flex min-h-7 items-center gap-0.5 rounded-full border border-dashed border-gray-400 px-2 text-xs font-medium text-gray-700 transition-colors hover:border-gray-600 hover:bg-gray-50"
      >
        <Plus className="h-3 w-3" aria-hidden />
        {i.recipientsAdd}
      </button>
    </div>
  );
}

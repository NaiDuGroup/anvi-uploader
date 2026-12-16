import { AtSign } from "lucide-react";
import type { TranslationDictionary } from "@/lib/i18n/types";

/** Small red «@» chip: the reader has an unseen mention in this order's comments. */
export function MentionChip({ t, className = "" }: { t: Pick<TranslationDictionary, "inbox">; className?: string }) {
  return (
    <span
      data-testid="order-mention-chip"
      title={t.inbox.mentionChipTitle}
      aria-label={t.inbox.mentionChipTitle}
      className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-0.5 text-white ${className}`}
    >
      <AtSign className="h-3 w-3" strokeWidth={2.5} aria-hidden />
    </span>
  );
}

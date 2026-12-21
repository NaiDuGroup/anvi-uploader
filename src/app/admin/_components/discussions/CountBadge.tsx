import { cn } from "@/lib/utils";

/**
 * Number on a comments / client chat icon of an order: red = unread FOR the
 * reader (`comments/audience.ts`), grey = all messages, nothing at zero. Calm:
 * never blinks, and never moves the row.
 */
export function DiscussionCountBadge({
  unread,
  total,
  corner = true,
}: {
  unread: number;
  total: number;
  /** Sits on the corner of an icon button (else in the line of its content). */
  corner?: boolean;
}) {
  const n = unread > 0 ? unread : total;
  if (n <= 0) return null;
  return (
    <span
      data-testid="discussion-count"
      data-tone={unread > 0 ? "unread" : "total"}
      className={cn(
        "inline-flex items-center justify-center rounded-full font-bold",
        corner ? "absolute -right-1 -top-1 h-4 min-w-4 px-1 text-[9px]" : "h-[18px] min-w-[18px] px-1 text-[10px]",
        unread > 0 ? "bg-red-500 text-white" : "bg-gray-200 text-gray-600",
      )}
    >
      {n > 99 ? "99+" : n}
    </span>
  );
}

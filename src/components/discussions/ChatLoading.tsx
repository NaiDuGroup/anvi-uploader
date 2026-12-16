/** Placeholder bubbles while a chat's first load is running (instead of «no messages yet»). */
export function ChatLoadingSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" data-testid="chat-loading">
      <div className="h-12 w-2/3 animate-pulse rounded-2xl bg-gray-100" />
      <div className="ml-auto h-10 w-1/2 animate-pulse rounded-2xl bg-gray-100" />
      <div className="h-16 w-3/4 animate-pulse rounded-2xl bg-gray-100" />
    </div>
  );
}

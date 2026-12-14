/** A cushion with its pinched corners, in the style of the lucide icons beside it (they have none). */
export function PillowIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M3 3c3 1.6 6 2 9 2s6-.4 9-2c-1.6 3-2 6-2 9s.4 6 2 9c-3-1.6-6-2-9-2s-6 .4-9 2c1.6-3 2-6 2-9s-.4-6-2-9z" />
      <path d="M12 14.6l-2.2-2.1a1.4 1.4 0 0 1 2-2l.2.2.2-.2a1.4 1.4 0 0 1 2 2z" />
    </svg>
  );
}

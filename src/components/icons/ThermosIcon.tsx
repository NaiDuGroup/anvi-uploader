/** A thermos in the style of the lucide icons beside it (they have none). */
export function ThermosIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M8 7V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v3" />
      <path d="M7 7h10v13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z" />
      <path d="M12 11v6" />
    </svg>
  );
}

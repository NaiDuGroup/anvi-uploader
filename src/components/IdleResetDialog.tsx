"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

/** The last seconds before an abandoned page starts over; only its button keeps the page. */
export function IdleResetDialog({ title, text, stayLabel, onStay }: { title: string; text: string; stayLabel: string; onStay: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    // The only control is the button: Tab stays on it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      e.preventDefault();
      box.current?.querySelector("button")?.focus();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      before?.focus?.();
    };
  }, []);
  return (
    <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/50 p-4">
      <div ref={box} tabIndex={-1} role="alertdialog" aria-modal="true" aria-labelledby="idle-title" aria-describedby="idle-text" className="w-full max-w-sm rounded-2xl bg-white p-6 text-center text-gray-900 shadow-xl outline-none" data-testid="idle-warning">
        <h2 id="idle-title" className="text-xl font-bold">
          {title}
        </h2>
        <p id="idle-text" className="mt-2 mb-5 text-sm text-gray-600 tabular-nums">
          {text}
        </p>
        <Button onClick={onStay} size="lg" className="w-full">
          {stayLabel}
        </Button>
      </div>
    </div>
  );
}

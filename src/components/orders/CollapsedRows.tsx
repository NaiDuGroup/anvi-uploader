"use client";

import { useState, type ReactElement, type ReactNode } from "react";

/**
 * A long list cut to its first rows with a button for the rest (a postcard
 * «Пакет файлов» may hold hundreds of files). `limit` null = always whole.
 */
export function CollapsedRows({
  rows,
  limit,
  showAll,
  collapse,
}: {
  rows: readonly ReactNode[];
  limit: number | null;
  /** Button texts: all rows / back to the first ones. */
  showAll: string;
  collapse: string;
}): ReactElement {
  const [all, setAll] = useState(false);
  const cut = limit != null && rows.length > limit;
  return (
    <>
      {cut && !all ? rows.slice(0, limit) : rows}
      {cut ? (
        <button type="button" onClick={() => setAll(!all)} className="text-[11px] font-medium text-blue-600 hover:underline">
          {all ? collapse : showAll}
        </button>
      ) : null}
    </>
  );
}

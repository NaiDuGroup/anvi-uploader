/** Keyboard rules of the app's custom selects (pure, unit-tested without a DOM). */

/** The parts of an option the keyboard needs. */
export interface SelectNavOption {
  label: string;
  disabled?: boolean;
}

/** First enabled option from `from` walking by `step`; -1 when there is none. */
export function nextEnabledIndex(options: readonly SelectNavOption[], from: number, step: 1 | -1): number {
  for (let i = from; i >= 0 && i < options.length; i += step) {
    if (!options[i]!.disabled) return i;
  }
  return -1;
}

export type SelectMove = "next" | "prev" | "first" | "last" | "pageDown" | "pageUp";

const PAGE = 10;

/** Where the highlight goes; it stops at the ends (like a native select) and skips disabled options. */
export function moveActiveIndex(options: readonly SelectNavOption[], active: number, move: SelectMove): number {
  const last = options.length - 1;
  const or = (found: number): number => (found >= 0 ? found : active);
  switch (move) {
    case "first":
      return or(nextEnabledIndex(options, 0, 1));
    case "last":
      return or(nextEnabledIndex(options, last, -1));
    case "next":
      return or(nextEnabledIndex(options, active + 1, 1));
    case "prev":
      return active < 0 ? or(nextEnabledIndex(options, last, -1)) : or(nextEnabledIndex(options, active - 1, -1));
    case "pageDown": {
      const to = Math.min(last, active + PAGE);
      const back = nextEnabledIndex(options, to, -1);
      return back > active ? back : or(nextEnabledIndex(options, to, 1));
    }
    case "pageUp": {
      const to = Math.max(0, active - PAGE);
      const fwd = nextEnabledIndex(options, to, 1);
      return fwd >= 0 && fwd < active ? fwd : or(nextEnabledIndex(options, to, -1));
    }
  }
}

/** Case- and diacritic-insensitive («față» is found by «fata»). */
export function foldForSearch(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trimStart();
}

/**
 * Option whose label starts with the typed text. One letter (also repeated:
 * «ааа») walks through the options from the next one on; more letters narrow
 * the search from the current one. -1 = nothing matches.
 */
export function typeaheadIndex(options: readonly SelectNavOption[], active: number, typed: string): number {
  const q = foldForSearch(typed);
  if (!q || options.length === 0) return -1;
  const labels = options.map((o) => foldForSearch(o.label));
  const find = (text: string, start: number): number => {
    for (let k = 0; k < options.length; k++) {
      const i = (Math.max(0, start) + k) % options.length;
      if (!options[i]!.disabled && labels[i]!.startsWith(text)) return i;
    }
    return -1;
  };
  const oneLetter = [...q].every((c) => c === q[0]);
  if (q.length > 1) {
    const exact = find(q, active);
    if (exact >= 0 || !oneLetter) return exact;
  }
  return find(q[0]!, active + 1);
}

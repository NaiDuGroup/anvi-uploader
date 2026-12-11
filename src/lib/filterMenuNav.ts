/**
 * Pure helpers of the admin orders filter dropdowns («Кто создал»,
 * «Клиент / дилер»): keyboard navigation, the staff list without the
 * signed-in user, and the «not found» label fallback.
 */

export type MenuNavKey = "ArrowDown" | "ArrowUp" | "Home" | "End";

export function isMenuNavKey(key: string): key is MenuNavKey {
  return key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End";
}

/**
 * Next highlighted option (index among the selectable options only, so group
 * headers / separators are never highlighted). Arrows wrap around; -1 when
 * there is nothing to highlight.
 */
export function nextActiveIndex(count: number, current: number, key: MenuNavKey): number {
  if (count <= 0) return -1;
  switch (key) {
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "ArrowDown":
      return current < 0 || current >= count - 1 ? 0 : current + 1;
    case "ArrowUp":
      return current <= 0 || current >= count ? count - 1 : current - 1;
  }
}

/** «Сотрудники» list: everybody but the signed-in user (they are «Мои»). */
export function staffWithoutSelf<A extends { id: string }>(authors: readonly A[], selfId: string): A[] {
  const self = selfId.toLowerCase();
  return authors.filter((a) => a.id.toLowerCase() !== self);
}

/** A `createdBy` naming the signed-in user (e.g. a colleague's link) is the same as «Мои». */
export function createdByForUser(createdBy: string, selfId: string): string {
  return createdBy && selfId && createdBy.toLowerCase() === selfId.toLowerCase() ? "mine" : createdBy;
}

/**
 * Label of an entity picked by id: its name; «not found» once the lookup is
 * over (finished without a match, or failed); `null` while still loading.
 */
export function idLabelOrFallback(
  name: string | null | undefined,
  lookup: "loading" | "done" | "failed",
  notFound: string,
): string | null {
  if (name) return name;
  return lookup === "loading" ? null : notFound;
}

/** Minimal row shape for {@link tidyMenuRows}. */
export type TidyRow = { type: "option" | "header" | "separator" | "note" };

/**
 * Drop decoration that would frame nothing after the search hid rows: a
 * separator only between visible content on both sides, a group header only
 * when its group (up to the next header / separator) has content. Content =
 * options and notes («…», «ничего не найдено»).
 */
export function tidyMenuRows<R extends TidyRow>(rows: readonly R[]): R[] {
  const isContent = (r: R) => r.type === "option" || r.type === "note";
  const out: R[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.type === "header") {
      let has = false;
      for (let j = i + 1; j < rows.length && rows[j]!.type !== "header" && rows[j]!.type !== "separator"; j++) {
        if (isContent(rows[j]!)) has = true;
      }
      if (has) out.push(r);
    } else if (r.type === "separator") {
      const before = out.some(isContent);
      const after = rows.slice(i + 1).some(isContent);
      const prev = out[out.length - 1];
      if (before && after && prev && prev.type !== "separator") out.push(r);
    } else {
      out.push(r);
    }
  }
  return out;
}

/** Name of an author who is not a staff list entry: cabinet users get a «дилер» / «кабинет» mark. */
export function lookedUpAuthorLabel(
  user: { name: string; kind: "staff" | "customer"; isDealer: boolean },
  labels: { dealer: (name: string) => string; cabinet: (name: string) => string },
): string {
  if (user.kind === "staff") return user.name;
  return user.isDealer ? labels.dealer(user.name) : labels.cabinet(user.name);
}

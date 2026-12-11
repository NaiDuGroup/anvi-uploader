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

/** Window event: something was read (thread opened) or answered — «Входящие» (counters + list) should refresh. */
export const INBOX_COUNT_CHANGED_EVENT = "anvi:inbox-count-changed";

export function notifyInboxCountChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(INBOX_COUNT_CHANGED_EVENT));
}

/** «5 мин», «3 ч», «2 д» — how long ago / how long someone waits. */
export function formatWait(ms: number, units: { d: string; h: string; m: string }): string {
  const min = Math.max(1, Math.floor(ms / 60_000));
  if (min < 60) return `${min} ${units.m}`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} ${units.h}`;
  return `${Math.floor(h / 24)} ${units.d}`;
}

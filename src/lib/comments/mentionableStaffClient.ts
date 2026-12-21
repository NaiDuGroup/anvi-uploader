"use client";

import type { MentionCandidate } from "./mentions";

/** Mentionable staff, loaded once per page (the list rarely changes). */
let staffCache: Promise<{ staff: MentionCandidate[]; meId: string | null }> | null = null;

export function loadMentionableStaff() {
  if (!staffCache) {
    staffCache = fetch("/api/comments/mentionable")
      .then((r) => (r.ok ? r.json() : { staff: [], meId: null }))
      .catch(() => ({ staff: [], meId: null }));
    // A failed load is retried on the next panel open.
    void staffCache.then((d) => {
      if (!d.staff?.length) staffCache = null;
    });
  }
  return staffCache;
}

/** Another user signed in: `meId` of the cached answer is somebody else. */
export function forgetMentionableStaff(): void {
  staffCache = null;
}

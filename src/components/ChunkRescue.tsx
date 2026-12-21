"use client";

import { watchChunks } from "@/lib/chunks/chunkRescue";

// With the module, not in an effect: a page whose own chunk hangs is never mounted. In a layout: its code comes apart from the page's.
watchChunks();

/** On a page of the constructor's way: its code chunks that hang are fetched again (`chunkRescue`). */
export function ChunkRescue() {
  return null;
}

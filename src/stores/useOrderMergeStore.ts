"use client";

import { create } from "zustand";

/** Orders ticked in the list and the open «Объединить в один заказ» dialog. Ticks survive a search or another page. */
interface OrderMergeState {
  selectedIds: string[];
  /** Orders the dialog is open for (null = closed). */
  dialogIds: string[] | null;
  toggle: (id: string) => void;
  clear: () => void;
  openDialog: (ids: readonly string[]) => void;
  closeDialog: () => void;
}

export const useOrderMergeStore = create<OrderMergeState>((set) => ({
  selectedIds: [],
  dialogIds: null,
  toggle: (id) =>
    set((s) => ({
      selectedIds: s.selectedIds.includes(id) ? s.selectedIds.filter((x) => x !== id) : [...s.selectedIds, id],
    })),
  clear: () => set({ selectedIds: [] }),
  openDialog: (ids) => set({ dialogIds: [...new Set(ids)] }),
  closeDialog: () => set({ dialogIds: null }),
}));

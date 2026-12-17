"use client";

import { createContext, useContext } from "react";

/**
 * «Показать на доске»: the exact line opened in «Весь заказ» gets a ring + pulse
 * and is scrolled to; other cards of the order a light ring. `nonce` re-triggers expand/scroll.
 */
export interface BoardOrderHighlight {
  orderId: string;
  orderLineId: string;
  nonce: number;
}

export interface BoardOrderPanelApi {
  /** Opens the «Весь заказ» panel from a board card. */
  openOrder: (orderId: string, orderLineId: string) => void;
  highlight: BoardOrderHighlight | null;
}

export const BoardOrderPanelContext = createContext<BoardOrderPanelApi>({
  openOrder: () => {},
  highlight: null,
});

export function useBoardOrderPanel(): BoardOrderPanelApi {
  return useContext(BoardOrderPanelContext);
}

/** How long the cards of a «Показать на доске» order stay highlighted. */
export const BOARD_HIGHLIGHT_MS = 4000;

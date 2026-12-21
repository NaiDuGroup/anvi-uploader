"use client";

import { useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { onOpenLineThread } from "@/lib/comments/openThreadEvent";
import { useDiscussions } from "@/stores/useDiscussions";

const DiscussionWindow = dynamic(() => import("./DiscussionWindow"), { ssr: false });

/**
 * The one discussion window of the admin app, drawn by the shell: opened from
 * the orders list, the ЦЕХ column, the board, line thread chips and notices
 * (`useDiscussions().open`). The page below keeps its scroll, page and filters;
 * on another page (a link, the browser's «Back») the window closes.
 */
export function DiscussionHost() {
  const target = useDiscussions((s) => s.target);
  const open = useDiscussions((s) => s.open);
  const close = useDiscussions((s) => s.close);

  // «Ветка · 3» chips on line cards.
  useEffect(
    () => onOpenLineThread((d) => open({ orderId: d.orderId, orderNumber: d.orderNumber, channel: "comments", lineId: d.lineId })),
    [open],
  );
  const pathname = usePathname();
  const openedOnRef = useRef(pathname);
  useEffect(() => {
    if (openedOnRef.current === pathname) return;
    openedOnRef.current = pathname;
    close();
  }, [pathname, close]);
  // Leaving the admin app closes it too.
  useEffect(() => close, [close]);

  if (!target) return null;
  return (
    <DiscussionWindow
      key={target.n}
      orderId={target.orderId}
      orderNumber={target.orderNumber}
      channel={target.channel}
      initialLineId={target.lineId}
      onClose={close}
      onMoveToComments={() => open({ ...target, channel: "comments", lineId: null })}
    />
  );
}

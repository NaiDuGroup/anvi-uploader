import type { ReactNode } from "react";
import BookkeepingSubNav from "../../../_components/bookkeeping/BookkeepingSubNav";

/** «Поставщики» sub-pages: invoices, payments, mappings (paths kept; the tab is «Поставщики»). */
export default function BookkeepingPurchasesLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="mx-auto w-full max-w-[1600px] px-4 pt-5 sm:px-5">
        <BookkeepingSubNav section="suppliers" />
      </div>
      {children}
    </>
  );
}

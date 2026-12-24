import type { ReactNode } from "react";
import BookkeepingSubNav from "../../../_components/bookkeeping/BookkeepingSubNav";

export default function BookkeepingDocumentsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="mx-auto w-full max-w-[1600px] px-4 pt-5 sm:px-5">
        <BookkeepingSubNav section="documents" />
      </div>
      {children}
    </>
  );
}

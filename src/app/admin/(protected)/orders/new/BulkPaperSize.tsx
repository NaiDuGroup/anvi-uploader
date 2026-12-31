"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { PAPER_OPTIONS, type PaperType } from "@/app/admin/_lib/constants";
import type { SlotPaperPrint } from "@/app/admin/_components/AdminPaperRowFields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MenuSelect } from "@/components/ui/MenuSelect";
import type { TranslationDictionary } from "@/lib/i18n/types";

export type PaperSizeFields = Pick<SlotPaperPrint, "paperType" | "customWidth" | "customHeight">;

/** «Размер для выбранных»: one paper size for all the ticked rows of plain printing on paper. */
export function BulkPaperSize({ rows, onApply, t }: { /** Ticked rows it goes to. */ rows: number; onApply: (size: PaperSizeFields) => void; t: TranslationDictionary }) {
  const [paperType, setPaperType] = useState<PaperType>("other");
  const [width, setWidth] = useState("");
  const [height, setHeight] = useState("");
  const labels: Record<PaperType, string> = {
    A0: t.upload.paperA0,
    A1: t.upload.paperA1,
    A2: t.upload.paperA2,
    A3: t.upload.paperA3,
    A4: t.upload.paperA4,
    A5: t.upload.paperA5,
    A6: t.upload.paperA6,
    other: t.upload.paperOther,
  };
  const typed: boolean = [width, height].every((v) => Number(v.replace(",", ".")) > 0);
  const ready: boolean = rows > 0 && (paperType !== "other" || typed);
  const side = (value: string, set: (v: string) => void, label: string) => (
    <Input
      type="text"
      inputMode="decimal"
      placeholder={label}
      aria-label={label}
      value={value}
      onChange={(e) => set(e.target.value.replace(/[^0-9.,]/g, ""))}
      className="h-9 w-20 min-w-0 px-2 text-xs"
    />
  );
  return (
    <form
      data-testid="bulk-paper-size"
      className="flex min-w-0 basis-full flex-wrap items-center gap-x-3 gap-y-2 pl-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onApply({ paperType, customWidth: width, customHeight: height });
      }}
    >
      <span className="shrink-0 whitespace-nowrap text-xs leading-none text-gray-500">{t.admin.newOrderPage.bulkSetSize}</span>
      <MenuSelect<PaperType>
        className="min-w-[6.5rem] max-w-[9rem]"
        value={paperType}
        options={PAPER_OPTIONS.map((value) => ({ value, label: labels[value] }))}
        onChange={setPaperType}
        ariaLabel={t.admin.newOrderPage.bulkSetSize}
        buttonClassName="h-9 min-h-9 justify-between px-2 text-xs font-medium text-gray-800"
      />
      {paperType === "other" ? (
        <span className="flex items-center gap-1">
          {side(width, setWidth, t.upload.widthCm)}
          <X className="h-3 w-3 shrink-0 text-gray-400" aria-hidden />
          {side(height, setHeight, t.upload.heightCm)}
        </span>
      ) : null}
      <Button type="submit" size="sm" className="shrink-0" disabled={!ready} title={rows === 0 ? t.admin.newOrderPage.bulkSizeRowsHint : undefined}>
        {t.admin.newOrderPage.bulkApply}
        {rows > 0 ? ` (${rows})` : ""}
      </Button>
    </form>
  );
}

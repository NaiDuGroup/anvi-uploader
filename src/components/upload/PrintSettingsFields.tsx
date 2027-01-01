"use client";

import type { ReactNode } from "react";
import { Minus, Plus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { MenuSelect } from "@/components/ui/MenuSelect";
import { GUEST_MAX_COPIES } from "@/lib/guestOrderLimits";
import { docUnitPrice, isMagnetSize, magnetUnitPrice, photoSizeText, SHOP_PHOTO_SIZES, SHOP_PRINT_MAX_COPIES, shopPhotoSize } from "@/lib/storefront/printPrices";
import type { PrintColor } from "@/lib/walkIn/paperUpload";
import { DOC_PAPERS, patchPhoto, typedPhotoSize, type CustomSize, type DocPaper, type DocSettings, type PhotoSettings, type PrintKind } from "@/lib/walkIn/printForm";
import { useLanguageStore } from "@/stores/useLanguageStore";

const COPY_QUICK_AMOUNTS = [10, 20, 50, 100] as const;
/** The price list stops there; nobody orders more on this page. */
const MAX_COPIES = Math.min(GUEST_MAX_COPIES, SHOP_PRINT_MAX_COPIES);

const sizeName = (id: string): string => {
  const s = shopPhotoSize(id);
  return s ? photoSizeText(s) : id;
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="min-w-0 text-sm text-gray-700">{label}</span>
      {children}
    </div>
  );
}

interface Choice<V extends string> {
  value: V;
  label: string;
  icon?: ReactNode;
  /** Gold unless said otherwise. */
  activeClass?: string;
}

/** Two or more buttons, one of them pressed; none when the files differ. */
function Segmented<V extends string>({ value, options, onChange, label }: { value: V | null; options: readonly Choice<V>[]; onChange: (v: V) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 overflow-hidden rounded-lg border border-gray-200">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`flex min-h-10 items-center gap-1.5 whitespace-nowrap px-2.5 py-2 text-sm sm:px-3 font-medium transition-colors ${
            value === o.value ? (o.activeClass ?? "bg-gold text-white") : "bg-white text-gray-600 hover:bg-gray-50"
          }`}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** «Фото / Документ»: two wide buttons, always there. `value` null = some files are one, some the other. */
export function KindSwitch({ value, onChange, photoDisabled = false }: { value: PrintKind | null; onChange: (k: PrintKind) => void; photoDisabled?: boolean }) {
  const t = useLanguageStore((s) => s.t.walkInPrint);
  return (
    <div role="group" aria-label={t.kind} className="grid grid-cols-2 gap-2" data-testid="upload-kind">
      {(["photo", "doc"] as const).map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          disabled={k === "photo" && photoDisabled}
          onClick={() => onChange(k)}
          data-testid={`upload-kind-${k}`}
          className={`flex min-h-14 flex-col items-center justify-center rounded-xl border-2 px-2 py-2 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
            value === k ? "border-gold bg-gold-light text-gold-text" : "border-gray-200 bg-white text-gray-700 hover:border-gray-300"
          }`}
        >
          <span className="text-sm font-semibold">{t[k]}</span>
          <span className={`text-xs ${value === k ? "text-gold-text" : "text-gray-500"}`}>{k === "photo" ? t.photoHint : t.docHint}</span>
        </button>
      ))}
    </div>
  );
}

function CustomSizeFields({ value, onChange }: { value: CustomSize; onChange: (v: CustomSize) => void }) {
  const t = useLanguageStore((s) => s.t.upload);
  const field = (key: keyof CustomSize, placeholder: string) => (
    <Input
      type="text"
      inputMode="decimal"
      placeholder={placeholder}
      aria-label={placeholder}
      value={value[key]}
      onChange={(e) => onChange({ ...value, [key]: e.target.value.replace(/[^0-9.,]/g, "") })}
      className="min-w-0 flex-1"
    />
  );
  return (
    <div className="flex items-center gap-2">
      {field("width", t.widthCm)}
      <X className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
      {field("height", t.heightCm)}
    </div>
  );
}

function CopiesField({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const t = useLanguageStore((s) => s.t.upload);
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="pt-2 text-sm text-gray-700">{t.copiesLabel}</span>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <div className="flex items-center overflow-hidden rounded-lg border border-gray-200">
          <button type="button" aria-label="−1" onClick={() => onChange(Math.max(1, value - 1))} disabled={value <= 1} className="min-h-10 px-3 text-gray-500 transition-colors hover:bg-gray-50 disabled:opacity-30">
            <Minus className="h-4 w-4" />
          </button>
          <span className="w-12 text-center text-sm font-medium tabular-nums text-gray-900">{value}</span>
          <button type="button" aria-label="+1" onClick={() => onChange(Math.min(MAX_COPIES, value + 1))} disabled={value >= MAX_COPIES} className="min-h-10 px-3 text-gray-500 transition-colors hover:bg-gray-50 disabled:opacity-30">
            <Plus className="h-4 w-4" />
          </button>
        </div>
        <div className="flex flex-wrap justify-end gap-1.5" role="group" aria-label={t.copiesQuickPresetsAria}>
          {COPY_QUICK_AMOUNTS.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => onChange(n)}
              className={`h-8 min-w-[2.25rem] rounded-md border px-1.5 text-xs font-semibold tabular-nums transition-colors ${
                value === n ? "border-gold bg-gold-light text-gold-text" : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50 active:bg-gray-100"
              }`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const SELECT_BUTTON = "h-10 min-h-10 justify-between px-2.5 text-sm font-medium text-gray-700 shadow-none";

export function PhotoFields({ value, copies, onChange, onCopies, showPrices }: { value: PhotoSettings; copies: number; onChange: (v: PhotoSettings) => void; onCopies: (n: number) => void; showPrices: boolean }) {
  const { t } = useLanguageStore();
  const w = t.walkInPrint;
  const { photo, resizedFrom } = value.choice;
  const magnet: boolean = photo.magnet === true;
  const polaroid: boolean = !value.custom && !!shopPhotoSize(photo.size)?.cards;
  const options = SHOP_PHOTO_SIZES.filter((s) => !magnet || isMagnetSize(s.id)).map((s) => ({
    value: s.id,
    label: photoSizeText(s),
    ...(showPrices ? { description: w.lei(magnet ? magnetUnitPrice(s.id)! : s.tiers[0]!.priceMdl) } : {}),
  }));
  return (
    <div className="space-y-4" data-testid="upload-photo-fields">
      <Row label={w.size}>
        <MenuSelect<string>
          className="w-44"
          value={value.custom ? "other" : photo.size}
          options={[...options, ...(magnet ? [] : [{ value: "other", label: w.otherSize }])]}
          onChange={(size) => onChange(size === "other" ? typedPhotoSize(value, value.custom ?? { width: "", height: "" }) : patchPhoto(value, { size }))}
          ariaLabel={w.size}
          buttonClassName={SELECT_BUTTON}
        />
      </Row>
      {value.custom && <CustomSizeFields value={value.custom} onChange={(custom) => onChange({ ...value, custom })} />}
      {resizedFrom && !value.custom && (
        <p role="alert" className="text-xs font-medium text-amber-700">
          {w.resized(sizeName(resizedFrom), sizeName(photo.size))}
        </p>
      )}
      <Row label={w.finish}>
        <Segmented
          label={w.finish}
          value={photo.finish}
          options={[
            { value: "glossy", label: w.glossy },
            { value: "matte", label: w.matte },
          ]}
          onChange={(finish) => onChange(patchPhoto(value, { finish }))}
        />
      </Row>
      <Row label={w.material}>
        <Segmented
          label={w.material}
          value={magnet ? "magnet" : "paper"}
          options={[
            { value: "paper", label: w.paper },
            { value: "magnet", label: w.magnet },
          ]}
          onChange={(v) => onChange(patchPhoto(value, { magnet: v === "magnet" }))}
        />
      </Row>
      {polaroid && (
        <div className="space-y-1.5">
          <Row label={w.cardFit}>
            <Segmented
              label={w.cardFit}
              value={photo.whole ? "whole" : "fill"}
              options={[
                { value: "fill", label: w.cardFill },
                { value: "whole", label: w.cardWhole },
              ]}
              onChange={(v) => onChange(patchPhoto(value, { whole: v === "whole" }))}
            />
          </Row>
          <p className="text-xs text-gray-500">{w.polaroidHint}</p>
        </div>
      )}
      <CopiesField value={copies} onChange={onCopies} />
    </div>
  );
}

export function DocFields({
  value,
  shownColor,
  copies,
  onChange,
  onCopies,
  showPrices,
}: {
  value: DocSettings;
  /** Colour of the files; null = they differ. */
  shownColor: PrintColor | null;
  copies: number;
  onChange: (v: DocSettings) => void;
  onCopies: (n: number) => void;
  showPrices: boolean;
}) {
  const { t } = useLanguageStore();
  const w = t.walkInPrint;
  const price = (p: DocPaper): string | undefined => {
    if (!showPrices) return undefined;
    if (p !== "A4" && p !== "A3") return w.studioPrice;
    const colors: readonly PrintColor[] = shownColor ? [shownColor] : ["bw", "color"];
    return colors.map((c) => `${c === "bw" ? t.upload.bwOption : t.upload.colorOption} ${w.lei(docUnitPrice(p, c, "one"))}`).join(" · ");
  };
  return (
    <div className="space-y-4" data-testid="upload-doc-fields">
      <Row label={t.upload.paperSize}>
        <MenuSelect<DocPaper>
          className="w-36"
          value={value.paper}
          options={DOC_PAPERS.map((p) => ({ value: p, label: p === "other" ? t.upload.paperOther : p, description: price(p) }))}
          onChange={(paper) => onChange({ ...value, paper })}
          ariaLabel={t.upload.paperSize}
          buttonClassName={SELECT_BUTTON}
        />
      </Row>
      {value.paper === "other" && <CustomSizeFields value={value.custom} onChange={(custom) => onChange({ ...value, custom })} />}
      <Row label={t.upload.colorModeLabel}>
        <Segmented<PrintColor>
          label={t.upload.colorModeLabel}
          value={shownColor}
          options={[
            { value: "color", label: t.upload.colorOption },
            { value: "bw", label: t.upload.bwOption, activeClass: "bg-gray-800 text-white" },
          ]}
          onChange={(color) => onChange({ ...value, color })}
        />
      </Row>
      <Row label={w.sides}>
        <Segmented
          label={w.sides}
          value={value.sides}
          options={[
            { value: "one", label: w.oneSided },
            { value: "two", label: w.twoSided },
          ]}
          onChange={(sides) => onChange({ ...value, sides })}
        />
      </Row>
      <CopiesField value={copies} onChange={onCopies} />
    </div>
  );
}

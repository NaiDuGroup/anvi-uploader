"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { MenuSelect, type MenuSelectOption } from "@/components/ui/MenuSelect";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { BusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import { POSTCARD_BLEED_CM, type PostcardSheetFormat } from "@/lib/postcard/postcard";
import { POSTCARD_PACK_MAX_CARDS, type PostcardPackSheet } from "@/lib/postcard/postcardPack";
import {
  canSplitCardPack,
  cardArtworkFits,
  cardPackAllFronts,
  cardPackBackFiles,
  cardPackBackToFront,
  cardPackFrontToBack,
  cardPackGroups,
  cardPackPieces,
  cardPackSides,
  confirmCardPack,
  removeCardPackBack,
  removeCardPackCard,
  setCardPackBack,
  setCardPackCopies,
  splitCardPackByOrder,
  type CardPackCard,
  type CardPackDraft,
  type CardPackFile,
} from "@/lib/postcard/postcardPackDraft";
import { PackThumbImage, usePackFileFacts } from "./packThumbs";
import { PostcardPackSheetPreview } from "./PostcardPackSheetPreview";

/** Plan and calculated price of the pack one way (sets apart / pooled). */
export interface PostcardPackQuote {
  sheets: PostcardPackSheet[];
  sheetsUsed: number;
  /** Null: the paper has no price. */
  totalMdl: number | null;
}

/** Designs shown before «показать все». */
const COLLAPSED_CARDS = 24;
const NONE = "";
const TO_BACK = "::toBack";
const MIXED = "::mixed";

const LABEL = "text-xs text-gray-600";
const LINK = "py-1 text-xs font-medium text-amber-800 underline-offset-2 hover:underline";
/** Thumbnail, front, back, copies, remove; the back goes under the front in a narrow box. */
const ROW_GRID =
  "grid grid-cols-[2.5rem_minmax(0,1fr)_4rem_2.25rem] items-center gap-x-2 gap-y-1 @2xl:grid-cols-[2.5rem_minmax(0,1.1fr)_minmax(0,1fr)_4rem_2.25rem]";
const BACK_CELL = "col-span-3 col-start-2 row-start-2 min-w-0 @2xl:col-span-1 @2xl:col-start-3 @2xl:row-start-1";

/** A whole number ≥ 1, applied while typed; blank when the scope holds different ones. */
function CountInput({
  value,
  onChange,
  ariaLabel,
  warn = false,
}: {
  value: number | null;
  onChange: (n: number) => void;
  ariaLabel: string;
  warn?: boolean;
}): ReactElement {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      aria-label={ariaLabel}
      placeholder="…"
      value={text ?? (value == null ? "" : String(value))}
      onFocus={(e) => {
        setText(value == null ? "" : String(value));
        e.target.select();
      }}
      onBlur={() => setText(null)}
      onChange={(e) => {
        const raw = e.target.value.replace(/\D/g, "").slice(0, 5);
        setText(raw);
        const n = Number.parseInt(raw, 10);
        if (Number.isInteger(n) && n >= 1) onChange(n);
      }}
      className={cn(
        "h-8 w-16 rounded-md border bg-white px-1.5 text-right text-sm tabular-nums text-gray-900",
        warn ? "border-amber-400" : "border-gray-300",
      )}
    />
  );
}

function same<T>(list: readonly T[]): T | undefined {
  return list.length > 0 && list.every((v) => v === list[0]) ? list[0] : undefined;
}

function Note({ children, action }: { children: ReactNode; action?: ReactNode }): ReactElement {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="flex min-w-0 items-start gap-1.5">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden />
        <span className="min-w-0">{children}</span>
      </span>
      {action}
    </li>
  );
}

const CardRow = memo(function CardRow({
  card,
  index,
  file,
  backOptions,
  problem,
  canRemove,
  onCopies,
  onBack,
  onRemove,
  t,
}: {
  card: CardPackCard;
  index: number;
  file: CardPackFile;
  backOptions: MenuSelectOption<string>[];
  problem: string | null;
  canRemove: boolean;
  onCopies: (index: number, n: number) => void;
  onBack: (index: number, value: string) => void;
  onRemove: (index: number) => void;
  t: TranslationDictionary;
}): ReactElement {
  const p = t.postcardPack;
  return (
    <li className={cn(ROW_GRID, "border-t border-gray-100 py-1.5", (card.copiesGuessed || card.backGuessed) && "bg-amber-50/60")}>
      <PackThumbImage file={file} />
      <span className="min-w-0">
        <span className="block truncate text-sm text-gray-900" title={file.name}>
          {file.name}
        </span>
        {problem ? <span className="block text-[11px] font-medium text-amber-800">{problem}</span> : null}
        {card.copiesGuessed ? <span className="block text-[11px] font-medium text-amber-800">{p.checkCopies}</span> : null}
      </span>
      <span className={BACK_CELL}>
        <MenuSelect<string>
          value={card.back ?? NONE}
          options={backOptions}
          onChange={(v) => onBack(index, v)}
          ariaLabel={p.backOf(file.name)}
          buttonClassName={cn("min-h-8 text-sm", card.backGuessed && "border-amber-400")}
          popoverMinWidthPx={240}
          ignoreReselect
        />
        {card.backGuessed ? <span className="block text-[11px] font-medium text-amber-800">{p.checkBack}</span> : null}
      </span>
      <CountInput value={card.copies} onChange={(n) => onCopies(index, n)} ariaLabel={p.copiesOf(file.name)} warn={card.copiesGuessed} />
      <button
        type="button"
        className="flex h-8 w-8 items-center justify-center justify-self-end rounded-md text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:invisible"
        aria-label={p.removeDesign(file.name)}
        disabled={!canRemove}
        onClick={() => onRemove(index)}
      >
        <Trash2 className="h-4 w-4" aria-hidden />
      </button>
    </li>
  );
});

/**
 * The designs of a «Пакет файлов» line under its order row: what the names
 * said, every design with its back and copies set by set, how the sets share
 * the sheets, and the sheets themselves. Everything read from a name can be
 * corrected here and stays amber until it is.
 */
export function PostcardPackEditor({
  draft,
  onChange,
  trim: trimSize,
  format,
  layout,
  quotes,
  shownTotalMdl,
  manualPrice,
  paperGsmMissing,
  t,
}: {
  draft: CardPackDraft;
  onChange: (next: CardPackDraft) => void;
  /** Finished size; null until it is typed. */
  trim: { trimWidthCm: number; trimHeightCm: number } | null;
  format: PostcardSheetFormat;
  layout: BusinessCardSheetLayout | null;
  /** Null while the line cannot be priced (size, paper, too many designs). */
  quotes: { separate: PostcardPackQuote; mixed: PostcardPackQuote } | null;
  /** The line price the row shows (sold / manual price included). */
  shownTotalMdl: number | null;
  /** The price is typed by hand: the sheets still differ, the price does not. */
  manualPrice: boolean;
  /** Weight the names state that no paper has. */
  paperGsmMissing: number | null;
  t: TranslationDictionary;
}): ReactElement {
  const p = t.postcardPack;
  const cur = t.admin.currency;
  const [showAll, setShowAll] = useState(false);
  const trimW = trimSize?.trimWidthCm ?? 0;
  const trimH = trimSize?.trimHeightCm ?? 0;
  const trim = useMemo(() => (trimW > 0 && trimH > 0 ? { widthCm: trimW, heightCm: trimH } : null), [trimW, trimH]);

  // Rows are memoised: their handlers stay the same and act on the latest draft.
  const latest = useRef({ draft, onChange });
  useEffect(() => {
    latest.current = { draft, onChange };
  });
  const edit = useCallback((fn: (d: CardPackDraft) => CardPackDraft) => {
    const { draft: d, onChange: send } = latest.current;
    const next = fn(d);
    if (next !== d) send(next);
  }, []);
  const onCopies = useCallback((index: number, n: number) => edit((d) => setCardPackCopies(d, { index }, n)), [edit]);
  const onBack = useCallback(
    (index: number, v: string) =>
      edit((d) => (v === TO_BACK ? cardPackFrontToBack(d, index) : setCardPackBack(d, { index }, v === NONE ? null : v))),
    [edit],
  );
  const onRemove = useCallback((index: number) => edit((d) => removeCardPackCard(d, index)), [edit]);

  const fileByKey = useMemo(() => new Map(draft.files.map((f) => [f.key, f])), [draft.files]);
  const backs = useMemo(() => cardPackBackFiles(draft), [draft]);
  const groups = useMemo(() => cardPackGroups(draft), [draft]);
  const many = draft.cards.length > 1;
  // The list changes only with the files that are backs, not with every typed number.
  const backsKey = backs.map((f) => f.key).join("\n");
  const backOptions = useMemo(
    (): MenuSelectOption<string>[] => [
      { value: NONE, label: p.noBack },
      ...backs.map((f) => ({ value: f.key, label: f.name, ...(f.group ? { description: p.setTitle(f.group) } : {}) })),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `backsKey` stands for `backs`
    [backsKey, p],
  );
  const cardOptions = useMemo(
    () => (many ? [...backOptions, { value: TO_BACK, label: p.fileIsBack }] : backOptions),
    [backOptions, many, p],
  );

  const facts = usePackFileFacts(draft.files);
  const problems = useMemo(() => {
    const aspect = new Set<string>();
    const pages = new Map<string, number>();
    for (const f of draft.files) {
      const fact = facts.get(f.key);
      if (!fact) continue;
      if (trim && fact.sizes.length > 0 && !fact.sizes.some((s) => cardArtworkFits(s, trim, POSTCARD_BLEED_CM))) aspect.add(f.key);
      if (fact.pages != null && fact.pages > 1) pages.set(f.key, fact.pages);
    }
    return { aspect, pages };
  }, [draft.files, facts, trim]);
  const problemOf = (key: string): string | null =>
    problems.pages.has(key)
      ? p.multiPagePdfShort(problems.pages.get(key)!)
      : problems.aspect.has(key)
        ? p.badProportionsShort
        : null;

  const pieces = cardPackPieces(draft);
  const twoSided = cardPackSides(draft) === "two";
  const quote = quotes ? (draft.separateSets ? quotes.separate : quotes.mixed) : null;
  const sizeText = trim ? `${cm(trim.widthCm)}×${cm(trim.heightCm)}` : "";
  const names = draft.names;
  const uncheckedCopies = draft.cards.filter((c) => c.copiesGuessed).length;
  const uncheckedBacks = draft.cards.filter((c) => c.backGuessed).length;
  const withoutBack = twoSided ? draft.cards.filter((c) => c.back == null).length : 0;
  const perSheet = layout?.cardsPerSheet ?? 0;
  const eachCopies = names?.sheetsOfEach && perSheet > 0 ? names.sheetsOfEach * perSheet : null;
  const offerSheetOfEach = eachCopies != null && uncheckedCopies > 0 && same(draft.cards.map((c) => c.copies)) !== eachCopies;
  const missing = draft.missingFiles ?? [];

  const summary = [
    p.designs(draft.cards.length),
    groups.length > 1 ? p.sets(groups.length) : null,
    p.pieces(pieces),
    quote ? p.sheets(quote.sheetsUsed, format) : null,
    quote ? (shownTotalMdl != null ? `${shownTotalMdl} ${cur}` : p.noPrice) : trim ? null : p.noSize,
  ].filter(Boolean);
  const said = names
    ? [
        names.size ? p.namesSize(`${cm(names.size.widthCm)}×${cm(names.size.heightCm)}`) : null,
        names.gsm ? p.namesGsm(names.gsm) : null,
        names.twoSidedNamed ? p.namesTwoSides : null,
      ].filter(Boolean)
    : null;

  const notes: ReactElement[] = [];
  if (missing.length > 0) {
    notes.push(<Note key="missing">{p.missingFiles(missing.slice(0, 5).join(", "), Math.max(0, missing.length - 5))}</Note>);
  }
  if (draft.cards.length > POSTCARD_PACK_MAX_CARDS) {
    notes.push(<Note key="many">{p.tooManyDesigns(POSTCARD_PACK_MAX_CARDS)}</Note>);
  }
  if (names?.sizesDiffer) notes.push(<Note key="sizes">{p.namesSizesDiffer}</Note>);
  else if (names && !names.size && !trim) notes.push(<Note key="size">{p.namesNoSize}</Note>);
  if (paperGsmMissing != null) notes.push(<Note key="paper">{p.namesPaperMissing(paperGsmMissing)}</Note>);
  else if (names && !names.gsm) notes.push(<Note key="gsm">{p.namesNoGsm}</Note>);
  if (names?.twoSidedNamed && !twoSided) {
    notes.push(
      <Note
        key="split"
        action={
          canSplitCardPack(draft) ? (
            <Button type="button" className="h-8 px-3 text-xs" data-testid="card-pack-split" onClick={() => edit(splitCardPackByOrder)}>
              {p.splitByOrder}
            </Button>
          ) : null
        }
      >
        {p.twoSidesNoBack}
      </Note>,
    );
  }
  if (offerSheetOfEach) {
    notes.push(
      <Note
        key="each"
        action={
          <Button
            type="button"
            variant="outline"
            className="h-8 px-3 text-xs"
            onClick={() => edit((d) => setCardPackCopies(d, "all", eachCopies!))}
          >
            {p.setSheetOfEach(eachCopies!)}
          </Button>
        }
      >
        {p.sheetOfEach(names!.sheetsOfEach!)}
      </Note>,
    );
  }
  if (names?.totalPieces != null && names.totalPieces !== pieces) {
    notes.push(<Note key="total">{p.totalDiffers(names.totalPieces, pieces)}</Note>);
  }
  if (uncheckedCopies > 0 || uncheckedBacks > 0) {
    const text = p.toCheckTitle(uncheckedCopies, uncheckedBacks);
    notes.push(
      <Note
        key="check"
        action={
          <Button type="button" variant="outline" className="h-8 px-3 text-xs" onClick={() => edit(confirmCardPack)}>
            {p.confirmAll}
          </Button>
        }
      >
        {`${p.toCheckLead} ${text}`}
      </Note>,
    );
  }
  if (withoutBack > 0) notes.push(<Note key="noback">{p.withoutBack(withoutBack)}</Note>);
  if (problems.aspect.size > 0) notes.push(<Note key="aspect">{p.badProportions(problems.aspect.size, sizeText)}</Note>);
  if (problems.pages.size > 0) notes.push(<Note key="pages">{p.multiPagePdf(problems.pages.size)}</Note>);

  // «Показать все»: whole pack first, set headers only for the shown designs.
  const shownCards = showAll ? draft.cards.length : Math.min(draft.cards.length, COLLAPSED_CARDS);
  const byGroup = groups.map((group) => ({
    group,
    all: draft.cards.filter((c) => c.group === group),
    shown: draft.cards.flatMap((card, index) => (index < shownCards && card.group === group ? [{ card, index }] : [])),
  }));
  const scopeBack = (cards: readonly CardPackCard[]): string => {
    const v = same(cards.map((c) => c.back));
    return v === undefined ? MIXED : (v ?? NONE);
  };

  return (
    <div
      data-testid="card-pack-editor"
      className="sticky left-3 w-[calc(100cqw-1.5rem)] space-y-3 rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-900"
    >
      <div className="space-y-1">
        <p className="font-semibold" data-testid="card-pack-summary">
          {summary.join(" · ")}
        </p>
        {said ? (
          <p className="text-xs text-gray-500">
            {p.namesTitle} {said.length > 0 ? said.join(" · ") : p.namesNothing}
          </p>
        ) : null}
      </div>

      {notes.length > 0 ? (
        <ul className="space-y-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-950" data-testid="card-pack-notes">
          {notes}
        </ul>
      ) : null}

      <div className="flex flex-col gap-4 @4xl:flex-row @4xl:items-start">
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
            <label className="flex flex-col gap-1">
              <span className={LABEL}>{p.copiesForAll}</span>
              <CountInput
                value={same(draft.cards.map((c) => c.copies)) ?? null}
                onChange={(n) => edit((d) => setCardPackCopies(d, "all", n))}
                ariaLabel={p.copiesForAll}
              />
            </label>
            {backs.length > 0 ? (
              <div className="flex min-w-0 max-w-full flex-col gap-1">
                <span className={LABEL}>{p.backForAll}</span>
                <MenuSelect<string>
                  className="w-56 max-w-full"
                  value={scopeBack(draft.cards)}
                  options={backOptions}
                  placeholder={p.choose}
                  onChange={(v) => edit((d) => setCardPackBack(d, "all", v === NONE ? null : v))}
                  ariaLabel={p.backForAll}
                  buttonClassName="min-h-8 text-sm"
                />
              </div>
            ) : null}
            {canSplitCardPack(draft) && !names?.twoSidedNamed ? (
              <button type="button" className={LINK} onClick={() => edit(splitCardPackByOrder)}>
                {p.splitByOrder}
              </button>
            ) : null}
            {backs.length > 0 ? (
              <button type="button" className={LINK} onClick={() => edit(cardPackAllFronts)}>
                {p.allFronts}
              </button>
            ) : null}
          </div>

          <div>
            <div className={cn(ROW_GRID, "pb-1 text-xs text-gray-500")} aria-hidden>
              <span />
              <span>{p.colFront}</span>
              <span className={cn(BACK_CELL, "hidden @2xl:block")}>{p.colBack}</span>
              <span className="text-right">{p.colCopies}</span>
              <span />
            </div>
            {byGroup.map(({ group, all, shown }) =>
              shown.length === 0 ? null : (
                <section key={group || "::root"} aria-label={group ? p.setTitle(group) : undefined} className="mb-3">
                  {groups.length > 1 ? (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-md bg-gray-50 px-2 py-1.5">
                      <span className="min-w-0 truncate font-medium" title={group}>
                        {group ? p.setTitle(group) : p.noSetTitle}
                      </span>
                      <span className="text-xs text-gray-500">
                        {p.designs(all.length)} · {p.pieces(all.reduce((sum, c) => sum + c.copies, 0))}
                      </span>
                      <label className="ml-auto flex items-center gap-1.5">
                        <span className={LABEL}>{p.copiesForSet}</span>
                        <CountInput
                          value={same(all.map((c) => c.copies)) ?? null}
                          onChange={(n) => edit((d) => setCardPackCopies(d, { group }, n))}
                          ariaLabel={`${p.copiesForSet}: ${group}`}
                        />
                      </label>
                      {backs.length > 0 ? (
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className={LABEL}>{p.backForSet}</span>
                          <MenuSelect<string>
                            className="w-40 max-w-full"
                            value={scopeBack(all)}
                            options={backOptions}
                            placeholder={p.choose}
                            onChange={(v) => edit((d) => setCardPackBack(d, { group }, v === NONE ? null : v))}
                            ariaLabel={`${p.backForSet}: ${group}`}
                            buttonClassName="min-h-8 text-sm"
                            popoverMinWidthPx={240}
                          />
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  <ul>
                    {shown.map(({ card, index }) => {
                      const file = fileByKey.get(card.front);
                      return file ? (
                        <CardRow
                          key={card.front + (draft.cards.findIndex((c) => c.front === card.front) === index ? "" : `:${index}`)}
                          card={card}
                          index={index}
                          file={file}
                          backOptions={cardOptions}
                          problem={problemOf(card.front) ?? (card.back ? problemOf(card.back) : null)}
                          canRemove={many}
                          onCopies={onCopies}
                          onBack={onBack}
                          onRemove={onRemove}
                          t={t}
                        />
                      ) : null;
                    })}
                  </ul>
                </section>
              ),
            )}
            {draft.cards.length > COLLAPSED_CARDS ? (
              <button type="button" className={LINK} data-testid="card-pack-show-all" onClick={() => setShowAll((v) => !v)}>
                {showAll ? p.collapse : p.showAll(draft.cards.length)}
              </button>
            ) : null}
          </div>

          {backs.length > 0 ? <BackFiles draft={draft} backs={backs} problemOf={problemOf} edit={edit} t={t} /> : null}
        </div>

        <div className="flex min-w-0 shrink-0 flex-col items-center gap-3 @4xl:w-72">
          {groups.length > 1 && quotes ? (
            <label className="flex w-full cursor-pointer items-start gap-2 rounded-md border border-gray-200 px-2.5 py-2">
              <input
                type="checkbox"
                className="mt-0.5 size-4 shrink-0 accent-gold"
                data-testid="card-pack-mix"
                checked={!draft.separateSets}
                onChange={(e) => edit((d) => ({ ...d, separateSets: !e.target.checked }))}
              />
              <span className="min-w-0 space-y-0.5">
                <span className="block font-medium">{p.mixSets}</span>
                {([
                  [p.separate, quotes.separate],
                  [p.mixed, quotes.mixed],
                ] as const).map(([label, q]) => (
                  <span key={label} className="block text-xs tabular-nums text-gray-600">
                    {label}: {p.sheets(q.sheetsUsed, format)}
                    {!manualPrice && q.totalMdl != null ? ` · ${q === quote && shownTotalMdl != null ? shownTotalMdl : q.totalMdl} ${cur}` : ""}
                  </span>
                ))}
                {!draft.separateSets ? <span className="block text-xs text-amber-800">{p.mixHint}</span> : null}
              </span>
            </label>
          ) : null}
          {quote && layout && trim ? (
            <PostcardPackSheetPreview draft={draft} layout={layout} sheets={quote.sheets} trim={trim} t={t} />
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** The files taken for backs: whose they are, and the way back to a front. */
function BackFiles({
  draft,
  backs,
  problemOf,
  edit,
  t,
}: {
  draft: CardPackDraft;
  backs: readonly CardPackFile[];
  problemOf: (key: string) => string | null;
  edit: (fn: (d: CardPackDraft) => CardPackDraft) => void;
  t: TranslationDictionary;
}): ReactElement {
  const p = t.postcardPack;
  const [showAll, setShowAll] = useState(false);
  const used = useMemo(() => {
    const n = new Map<string, number>();
    for (const c of draft.cards) if (c.back != null) n.set(c.back, (n.get(c.back) ?? 0) + 1);
    return n;
  }, [draft.cards]);
  const shown = showAll ? backs : backs.slice(0, 8);
  return (
    <section aria-label={p.backsTitle} data-testid="card-pack-backs">
      <p className="mb-1 text-xs text-gray-500">{p.backsTitle}</p>
      <ul>
        {shown.map((f) => {
          const n = used.get(f.key) ?? 0;
          const problem = problemOf(f.key);
          return (
            <li key={f.key} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-gray-100 py-1.5">
              <PackThumbImage file={f} />
              <span className="min-w-0 flex-1 basis-40">
                <span className="block truncate" title={f.name}>
                  {f.name}
                </span>
                <span className={cn("block text-[11px]", n > 0 ? "text-gray-500" : "font-medium text-amber-800")}>
                  {[f.group ? p.setTitle(f.group) : null, n > 0 ? p.backUsed(n) : p.backUnused, problem].filter(Boolean).join(" · ")}
                </span>
              </span>
              <button type="button" className={LINK} onClick={() => edit((d) => cardPackBackToFront(d, f.key))}>
                {p.fileIsFront}
              </button>
              <button
                type="button"
                className="flex h-8 w-8 items-center justify-center rounded-md text-gray-400 hover:bg-red-50 hover:text-red-600"
                aria-label={p.removeBack(f.name)}
                onClick={() => edit((d) => removeCardPackBack(d, f.key))}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
      {backs.length > 8 ? (
        <button type="button" className={LINK} onClick={() => setShowAll((v) => !v)}>
          {showAll ? p.collapse : p.showAll(backs.length)}
        </button>
      ) : null}
    </section>
  );
}

/** 5.5 → «5,5»: centimetres with a decimal comma. */
function cm(v: number): string {
  return String(Math.round(v * 100) / 100).replace(".", ",");
}

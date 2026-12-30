"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { AlertCircle, AlertTriangle, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { MenuSelect, type MenuSelectOption } from "@/components/ui/MenuSelect";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { BusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import type { PostcardSheetFormat } from "@/lib/postcard/postcard";
import type { checkCardPackFiles, PackFileFact, PackFileProblem } from "@/lib/postcard/postcardPackCheck";
import { POSTCARD_PACK_MAX_CARDS, isPostcardCalendar, postcardAssemblyFacts, type PostcardPackAssembly, type PostcardPackSheet } from "@/lib/postcard/postcardPack";
import {
  canSplitCardPack,
  canTurnCardPackBacks,
  cardPackAllFronts,
  cardPackBackFiles,
  cardPackBackToFront,
  cardPackData,
  cardPackFrontToBack,
  cardPackGroups,
  cardPackMostlyUnused,
  cardPackPieces,
  cardPackSides,
  confirmCardPack,
  removeCardPackBack,
  removeCardPackCard,
  removeCardPackFiles,
  removeUnusedCardPackFiles,
  restoreCardPackBacks,
  setCardPackAssembly,
  setCardPackBack,
  setCardPackCopies,
  setCardPackExactSize,
  setCardPackHeadUpBacks,
  splitCardPackByOrder,
  type CardPackCard,
  type CardPackDraft,
  type CardPackFile,
} from "@/lib/postcard/postcardPackDraft";
import { PackThumbImage } from "./packThumbs";
import { PostcardPackSheetPreview } from "./PostcardPackSheetPreview";

/** Plan and calculated price of the pack one way (sets apart / pooled). */
export interface PostcardPackQuote {
  /** The sheet it is cheaper on, and the grid on it. */
  format: PostcardSheetFormat;
  layout: BusinessCardSheetLayout;
  sheets: PostcardPackSheet[];
  sheetsUsed: number;
  /** Null: the paper has no price. */
  totalMdl: number | null;
}

/** Designs shown before «показать все», shared out among the sets. */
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

const ASSEMBLIES: readonly PostcardPackAssembly[] = [
  { binding: "spiral", edge: "top" },
  { binding: "spiral", edge: "left" },
  { binding: "none", edge: "left" },
];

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
  thumb,
  page,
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
  /** Number of the page in its calendar / block (its copies are set for all at once); null = loose cards. */
  page: number | null;
  file: CardPackFile;
  /** The picture that tells the design: its front, or its back when the front is common. */
  thumb: CardPackFile;
  backOptions: MenuSelectOption<string>[];
  /** Why the front or its back cannot be printed. */
  problem: string | null;
  canRemove: boolean;
  onCopies: (index: number, n: number) => void;
  onBack: (index: number, value: string) => void;
  onRemove: (index: number) => void;
  t: TranslationDictionary;
}): ReactElement {
  const p = t.postcardPack;
  return (
    <li className={cn(ROW_GRID, "border-t border-gray-100 py-1.5", ((card.copiesGuessed && page == null) || card.backGuessed) && "bg-amber-50/60")}>
      <PackThumbImage file={thumb} />
      <span className="min-w-0">
        <span className="block truncate text-sm text-gray-900" title={file.name}>
          {file.name}
        </span>
        {problem ? <span className="block text-[11px] font-medium text-red-700">{problem}</span> : null}
        {card.copiesGuessed && page == null ? <span className="block text-[11px] font-medium text-amber-800">{p.checkCopies}</span> : null}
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
      {page != null ? (
        <span className="pr-1.5 text-right text-sm tabular-nums text-gray-600">{page}</span>
      ) : (
        <CountInput value={card.copies} onChange={(n) => onCopies(index, n)} ariaLabel={p.copiesOf(file.name)} warn={card.copiesGuessed} />
      )}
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
  quotes,
  shownTotalMdl,
  manualPrice,
  paperGsmMissing,
  check,
  factOf,
  t,
}: {
  draft: CardPackDraft;
  onChange: (next: CardPackDraft) => void;
  /** Finished size; null until it is typed. */
  trim: { trimWidthCm: number; trimHeightCm: number } | null;
  /** Null while the line cannot be priced (size, paper, too many designs). */
  quotes: { separate: PostcardPackQuote; mixed: PostcardPackQuote } | null;
  /** The line price the row shows (sold / manual price included). */
  shownTotalMdl: number | null;
  /** The price is typed by hand: the sheets still differ, the price does not. */
  manualPrice: boolean;
  /** Weight the names state that no paper has. */
  paperGsmMissing: number | null;
  /** The files against the finished size: the same answer that blocks «Далее». */
  check: ReturnType<typeof checkCardPackFiles>;
  /** What is known of each file (the problems are already in `check`). */
  factOf?: (f: CardPackFile) => PackFileFact | undefined;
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
  /** Numbered cards: one front on every card, the back is the design. */
  const commonFront = many && draft.cards.every((c) => c.front === draft.cards[0]!.front);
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
    () => (many && !commonFront ? [...backOptions, { value: TO_BACK, label: p.fileIsBack }] : backOptions),
    [backOptions, many, commonFront, p],
  );

  const sizeText = trim ? size(trim) : "";
  const problems = new Map(check.problems.map((x) => [x.file.key, problemText(x, sizeText, p)]));
  const problemOf = (key: string): string | null => problems.get(key) ?? null;
  const badKeys = new Set(problems.keys());
  const someFit = badKeys.size > 0 && draft.cards.some((c) => !badKeys.has(c.front));

  const pieces = cardPackPieces(draft);
  const twoSided = cardPackSides(draft) === "two";
  const quote = quotes ? (draft.separateSets ? quotes.separate : quotes.mixed) : null;
  const names = draft.names;
  const uncheckedCopies = draft.cards.filter((c) => c.copiesGuessed).length;
  const uncheckedBacks = draft.cards.filter((c) => c.backGuessed).length;
  const withoutBack = twoSided ? draft.cards.filter((c) => c.back == null).length : 0;
  const perSheet = quote?.layout.cardsPerSheet ?? 0;
  const eachCopies = names?.sheetsOfEach && perSheet > 0 ? names.sheetsOfEach * perSheet : null;
  const offerSheetOfEach = eachCopies != null && uncheckedCopies > 0 && same(draft.cards.map((c) => c.copies)) !== eachCopies;
  const unused = cardPackMostlyUnused(draft);
  const missing = draft.missingFiles ?? [];
  const { assembly } = draft;
  const turnsBacks = canTurnCardPackBacks(draft);
  const book = assembly ? postcardAssemblyFacts(cardPackData(draft)) : null;
  const calendar = assembly == null || isPostcardCalendar(assembly);

  const summary = [
    ...(book
      ? [t.postcardPackBoard.assembly(book)]
      : [p.designs(draft.cards.length), groups.length > 1 ? p.sets(groups.length) : null, p.pieces(pieces)]),
    quote ? p.sheets(quote.sheetsUsed, quote.format) : null,
    quote ? (shownTotalMdl != null ? `${shownTotalMdl} ${cur}` : p.noPrice) : trim ? null : p.noSize,
  ].filter(Boolean);
  const said = names
    ? [
        names.size ? p.namesSize(`${cm(names.size.widthCm)}×${cm(names.size.heightCm)}`) : null,
        names.gsm ? p.namesGsm(names.gsm) : null,
        names.twoSidedNamed ? p.namesTwoSides : null,
        names.creaseLines ? p.namesCrease(names.creaseLines) : null,
      ].filter(Boolean)
    : null;

  const notes: ReactElement[] = [];
  if (names?.splitSizes) {
    notes.push(<Note key="splitSizes">{p.splitBySize(names.splitSizes.map((s) => size(s)).join(", "))}</Note>);
  }
  if (names?.inlay && (draft.exactSize || (draft.headUpBacks && turnsBacks))) {
    notes.push(<Note key="inlay">{p.inlayPreset(draft.exactSize === true, draft.headUpBacks === true && turnsBacks)}</Note>);
  }
  if (missing.length > 0) {
    notes.push(<Note key="missing">{p.missingFiles(missing.slice(0, 5).join(", "), Math.max(0, missing.length - 5))}</Note>);
  }
  if (draft.cards.length > POSTCARD_PACK_MAX_CARDS) {
    notes.push(<Note key="many">{p.tooManyDesigns(POSTCARD_PACK_MAX_CARDS)}</Note>);
  }
  if (names?.sizesDiffer) notes.push(<Note key="sizes">{p.namesSizesDiffer}</Note>);
  else if (names && !names.size && !trim) notes.push(<Note key="size">{p.namesNoSize}</Note>);
  if (draft.paperChosen) {
    // The manager has already looked at the paper.
  } else if (paperGsmMissing != null) notes.push(<Note key="paper">{p.namesPaperMissing(paperGsmMissing)}</Note>);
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
  if (offerSheetOfEach && !assembly) {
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
  if (!assembly && names?.totalPieces != null && names.totalPieces !== pieces) {
    notes.push(<Note key="total">{p.totalDiffers(names.totalPieces, pieces)}</Note>);
  }
  const confirm = (
    <Button type="button" variant="outline" className="h-8 px-3 text-xs" onClick={() => edit(confirmCardPack)}>
      {p.confirmAll}
    </Button>
  );
  if (uncheckedCopies > 0) {
    notes.push(
      <Note key="copies" action={uncheckedBacks > 0 ? null : confirm}>
        {assembly ? p.assembly.booksToCheck(calendar) : p.copiesToCheck(uncheckedCopies)}
      </Note>,
    );
  }
  if (uncheckedBacks > 0) {
    notes.push(
      <Note key="backs" action={confirm}>
        {commonFront ? p.oneFront(backs.length) : draft.backsFrom === "order" ? p.backsFromOrder(uncheckedBacks) : p.backsFromNames(uncheckedBacks)}
      </Note>,
    );
  }
  if (withoutBack > 0) notes.push(<Note key="noback">{p.withoutBack(withoutBack)}</Note>);

  // Folded, every set keeps its header and shows its first designs.
  const perSet = Math.floor(COLLAPSED_CARDS / groups.length);
  const byGroup = groups.map((group) => {
    const all = draft.cards.flatMap((card, index) => (card.group === group ? [{ card, index }] : []));
    return { group, all: all.map((x) => x.card), shown: showAll ? all : all.slice(0, perSet) };
  });
  const folded = byGroup.some((g) => g.all.length > perSet);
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
            {names?.fromNotes ? p.namesNotesTitle : p.namesTitle} {said.length > 0 ? said.join(" · ") : p.namesNothing}
          </p>
        ) : null}
      </div>

      {check.problems.length > 0 ? (
        <BadFiles
          problems={check.problems}
          textOf={(x) => problems.get(x.file.key) ?? ""}
          onRemove={someFit ? () => edit((d) => removeCardPackFiles(d, badKeys)) : null}
          t={t}
        />
      ) : null}
      {unused > 0 ? (
        <div className="space-y-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-2 text-xs text-red-900" role="alert" data-testid="card-pack-unused">
          <p className="flex items-start gap-1.5 text-sm font-semibold">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden />
            {p.unusedMost(unused, draft.files.length)}
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button type="button" variant="outline" className="h-8 px-3 text-xs" onClick={() => edit(cardPackAllFronts)}>
              {p.allFronts}
            </Button>
            <Button type="button" variant="outline" className="h-8 px-3 text-xs" data-testid="card-pack-remove-unused" onClick={() => edit(removeUnusedCardPackFiles)}>
              {p.removeBad(unused)}
            </Button>
          </div>
        </div>
      ) : null}
      {check.pending > 0 ? (
        <p className="text-xs text-gray-500" role="status">
          {p.checkingFiles(check.total - check.pending, check.total)}
        </p>
      ) : null}

      {notes.length > 0 ? (
        <ul className="space-y-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-950" data-testid="card-pack-notes">
          {notes}
        </ul>
      ) : null}

      <div className="flex flex-col gap-4 @4xl:flex-row @4xl:items-start">
        <div className="min-w-0 flex-1 space-y-3">
          {many || assembly ? (
            <div className={cn("space-y-2 rounded-md border px-2.5 py-2", assembly ? "border-gold bg-amber-50/40" : "border-gray-200")}>
              <label className="flex cursor-pointer items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 shrink-0 accent-gold"
                  data-testid="card-pack-assembly"
                  checked={assembly != null}
                  onChange={(e) => edit((d) => setCardPackAssembly(d, e.target.checked ? ASSEMBLIES[0]! : null))}
                />
                <span className="min-w-0">
                  <span className="block font-medium">{p.assembly.toggle}</span>
                  <span className="block text-xs text-gray-600">{p.assembly.hint}</span>
                </span>
              </label>
              {assembly ? (
                <div className="flex flex-wrap items-end gap-x-4 gap-y-2 pl-6">
                  <label className="flex flex-col gap-1">
                    <span className={LABEL}>{p.assembly.books(calendar)}</span>
                    <CountInput
                      value={same(draft.cards.map((c) => c.copies)) ?? null}
                      onChange={(n) => edit((d) => setCardPackCopies(d, "all", n))}
                      ariaLabel={p.assembly.books(calendar)}
                      warn={uncheckedCopies > 0}
                    />
                  </label>
                  <div className="flex flex-col gap-1" role="group" aria-label={p.assembly.binding}>
                    <span className={LABEL}>{p.assembly.binding}</span>
                    <span className="flex flex-wrap gap-1">
                      {ASSEMBLIES.map((a) => {
                        const on = a.binding === assembly.binding && (a.binding === "none" || a.edge === assembly.edge);
                        return (
                          <button
                            key={`${a.binding}-${a.edge}`}
                            type="button"
                            aria-pressed={on}
                            onClick={() => edit((d) => setCardPackAssembly(d, a))}
                            className={cn(
                              "h-8 rounded-md border px-2 text-xs font-medium",
                              on ? "border-gold bg-amber-50 text-amber-950" : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
                            )}
                          >
                            {a.binding === "none" ? p.assembly.none : a.edge === "top" ? p.assembly.spiralTop : p.assembly.spiralLeft}
                          </button>
                        );
                      })}
                    </span>
                  </div>
                  {twoSided ? <p className="basis-full text-xs text-gray-600">{p.assembly.backTurn}</p> : null}
                </div>
              ) : null}
            </div>
          ) : null}
          <div className="space-y-2 rounded-md border border-gray-200 px-2.5 py-2">
            <label className="flex cursor-pointer items-start gap-2">
              <input
                type="checkbox"
                className="mt-0.5 size-4 shrink-0 accent-gold"
                data-testid="card-pack-exact-size"
                checked={draft.exactSize === true}
                onChange={(e) => edit((d) => setCardPackExactSize(d, e.target.checked))}
              />
              <span className="min-w-0">
                <span className="block font-medium">{p.exactSize}</span>
                <span className="block text-xs text-gray-600">{p.exactSizeHint}</span>
              </span>
            </label>
            {turnsBacks ? (
              <div className="space-y-1 pl-6" role="group" aria-label={p.backTurn} data-testid="card-pack-back-turn">
                <span className={LABEL}>{p.backTurn}</span>
                <span className="flex flex-wrap gap-1">
                  {([false, true] as const).map((headUp) => {
                    const on = (draft.headUpBacks === true) === headUp;
                    return (
                      <button
                        key={String(headUp)}
                        type="button"
                        aria-pressed={on}
                        onClick={() => edit((d) => setCardPackHeadUpBacks(d, headUp))}
                        className={cn(
                          "min-h-8 rounded-md border px-2 text-xs font-medium",
                          on ? "border-gold bg-amber-50 text-amber-950" : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
                        )}
                      >
                        {headUp ? p.backHeadUp : p.backOverTop}
                      </button>
                    );
                  })}
                </span>
                <span className="block text-xs text-gray-600">{draft.headUpBacks ? p.backHeadUpHint : p.backOverTopHint}</span>
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
            {assembly ? null : (
              <label className="flex flex-col gap-1">
                <span className={LABEL}>{p.copiesForAll}</span>
                <CountInput
                  value={same(draft.cards.map((c) => c.copies)) ?? null}
                  onChange={(n) => edit((d) => setCardPackCopies(d, "all", n))}
                  ariaLabel={p.copiesForAll}
                />
              </label>
            )}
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
            {draft.beforeAllFronts ? (
              <button type="button" className={LINK} data-testid="card-pack-restore-backs" onClick={() => edit(restoreCardPackBacks)}>
                {p.restoreBacks}
              </button>
            ) : null}
          </div>

          <div>
            <div className={cn(ROW_GRID, "pb-1 text-xs text-gray-500")} aria-hidden>
              <span />
              <span>{p.colFront}</span>
              <span className={cn(BACK_CELL, "hidden @2xl:block")}>{p.colBack}</span>
              <span className="text-right">{assembly ? p.assembly.colPage : p.colCopies}</span>
              <span />
            </div>
            {byGroup.map(({ group, all, shown }) => (
                <section key={group || "::root"} aria-label={group ? p.setTitle(group) : undefined} className="mb-3">
                  {groups.length > 1 ? (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-md bg-gray-50 px-2 py-1.5">
                      <span className="min-w-0 truncate font-medium" title={group}>
                        {group ? p.setTitle(group) : p.noSetTitle}
                      </span>
                      <span className="text-xs text-gray-500">
                        {p.designs(all.length)} · {p.pieces(all.reduce((sum, c) => sum + c.copies, 0))}
                      </span>
                      {assembly ? null : (
                        <label className="ml-auto flex items-center gap-1.5">
                          <span className={LABEL}>{p.copiesForSet}</span>
                          <CountInput
                            value={same(all.map((c) => c.copies)) ?? null}
                            onChange={(n) => edit((d) => setCardPackCopies(d, { group }, n))}
                            ariaLabel={`${p.copiesForSet}: ${group}`}
                          />
                        </label>
                      )}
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
                    {shown.map(({ card, index }, at) => {
                      const file = fileByKey.get(card.front);
                      return file ? (
                        <CardRow
                          key={card.front + (draft.cards.findIndex((c) => c.front === card.front) === index ? "" : `:${index}`)}
                          card={card}
                          index={index}
                          file={file}
                          thumb={(commonFront && card.back ? fileByKey.get(card.back) : null) ?? file}
                          page={assembly ? at + 1 : null}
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
            ))}
            {folded ? (
              <button type="button" className={LINK} data-testid="card-pack-show-all" onClick={() => setShowAll((v) => !v)}>
                {showAll ? p.collapse : p.showAll(draft.cards.length)}
              </button>
            ) : null}
          </div>

          {backs.length > 0 ? <BackFiles draft={draft} backs={backs} problemOf={problemOf} edit={edit} t={t} /> : null}
        </div>

        <div className="flex min-w-0 shrink-0 flex-col items-center gap-3 @4xl:w-72">
          {groups.length > 1 && quotes && !assembly ? (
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
                    {label}: {p.sheets(q.sheetsUsed, q.format)}
                    {!manualPrice && q.totalMdl != null ? ` · ${q === quote && shownTotalMdl != null ? shownTotalMdl : q.totalMdl} ${cur}` : ""}
                  </span>
                ))}
                {!draft.separateSets ? <span className="block text-xs text-amber-800">{p.mixHint}</span> : null}
              </span>
            </label>
          ) : null}
          {quote && trim ? (
            <PostcardPackSheetPreview draft={draft} layout={quote.layout} sheets={quote.sheets} trim={trim} factOf={factOf} t={t} />
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Every file that cannot be printed, with the reason; `onRemove` null when none would be left. */
function BadFiles({
  problems,
  textOf,
  onRemove,
  t,
}: {
  problems: readonly PackFileProblem[];
  textOf: (x: PackFileProblem) => string;
  onRemove: (() => void) | null;
  t: TranslationDictionary;
}): ReactElement {
  const p = t.postcardPack;
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? problems : problems.slice(0, 8);
  return (
    <div className="space-y-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-2 text-xs text-red-900" role="alert" data-testid="card-pack-bad-files">
      <p className="flex items-start gap-1.5 text-sm font-semibold">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden />
        {onRemove ? p.badFiles(problems.length) : p.badFilesAll}
      </p>
      <ul className="space-y-0.5">
        {shown.map((x) => (
          <li key={x.file.key} className="break-words">
            <span className="font-medium">{[x.file.group, x.file.name].filter(Boolean).join(" · ")}</span> — {textOf(x)}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {onRemove ? (
          <Button type="button" variant="outline" className="h-8 px-3 text-xs" data-testid="card-pack-remove-bad" onClick={onRemove}>
            {p.removeBad(problems.length)}
          </Button>
        ) : null}
        {problems.length > 8 ? (
          <button type="button" className={LINK} onClick={() => setShowAll((v) => !v)}>
            {showAll ? p.collapse : p.showAll(problems.length)}
          </button>
        ) : null}
        {onRemove && problems.some((x) => x.kind === "shape") ? <span>{p.badFilesSizeHint}</span> : null}
      </div>
    </div>
  );
}

function problemText(x: PackFileProblem, sizeText: string, p: TranslationDictionary["postcardPack"]): string {
  if (x.kind === "broken") return p.fileBroken;
  if (x.kind === "pages") return p.filePages(x.pages);
  if (x.kind === "small") return p.fileSmall(sizeText, x.dpi);
  return x.actual ? p.filePage(sizeText, size(x.needed), size(x.actual)) : p.fileShape(sizeText, size(x.needed));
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

function size(s: { widthCm: number; heightCm: number }): string {
  return `${cm(s.widthCm)}×${cm(s.heightCm)}`;
}

/** 5.5 → «5,5»: centimetres with a decimal comma. */
function cm(v: number): string {
  return String(Math.round(v * 100) / 100).replace(".", ",");
}

"use client";

import { useContext, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { ChevronLeft, ChevronRight, Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { planPostcardPack, postcardAssemblyFacts, postcardPackGroups, postcardPackPieces, type PostcardPackSheet } from "@/lib/postcard/postcardPack";
import { PackCardPicture } from "@/app/admin/_components/postcardPack/PackCardPicture";
import { useFileMetaMap } from "@/lib/files/useFileMeta";
import type { FileMetaJson } from "@/lib/files/fileMetaFormat";
import { fileRealSizeMm } from "@/lib/sheetProduct/wholeSheet";
import { isLegacyBoardLine } from "@/lib/workshopBoard/lineStatusClient";
import type { PostcardPackFacts, SheetProductLineFacts, WorkshopBoardFile, WorkshopBoardLine } from "@/lib/workshopBoard/types";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { useWorkshopBoardStore } from "@/stores/useWorkshopBoardStore";
import { OpenFileContext } from "./BoardFiles";

const SHEET_URL = "/api/workshop-board/sheet-product-layout";
/** Designs listed before «Показать все». */
const LISTED = 6;

type PostcardFacts = NonNullable<SheetProductLineFacts["postcard"]>;

/** A distinct sheet of the pack with its printed numbers (1-based). */
export interface NumberedPackSheet extends PostcardPackSheet {
  from: number;
  to: number;
}

export function numberedPackSheets(pack: PostcardPackFacts, perSheet: number): NumberedPackSheet[] {
  let printed = 0;
  return planPostcardPack({ cards: pack.cards, perSheet, separateSets: pack.separateSets, assembly: pack.assembly }).map((s) => {
    const from = printed + 1;
    printed += s.count;
    return { ...s, from, to: printed };
  });
}

/** «1–4» of a set on its own sheets; null when sets share sheets. */
export function packSetSheets(sheets: readonly NumberedPackSheet[], group: string): string | null {
  const own = sheets.filter((s) => s.group === group);
  if (own.length === 0 || sheets.some((s) => s.group === null)) return null;
  const from = own[0]!.from;
  const to = own[own.length - 1]!.to;
  return from === to ? String(from) : `${from}–${to}`;
}

/** True once the element has been (nearly) on screen: the board may hold many packs. */
function useSeen<E extends Element>() {
  const ref = useRef<E | null>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (seen || !el) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return { ref, seen };
}

interface CardPicture {
  url: string;
  width: number;
  height: number;
}

/** Small server pictures of the files, with their upright pixels; a file without a picture stays blank. */
function useCardPictures(fileIds: readonly string[], enabled: boolean): ReadonlyMap<string, CardPicture> {
  const [pictures, setPictures] = useState<ReadonlyMap<string, CardPicture>>(() => new Map());
  const key = enabled ? fileIds.join(",") : "";
  useEffect(() => {
    if (!key) return;
    let alive = true;
    for (const id of key.split(",")) {
      const img = new Image();
      const url = `/api/admin/library/order-file-thumb/${id}`;
      img.onload = () => {
        if (!alive || !(img.naturalWidth > 0)) return;
        setPictures((prev) => (prev.has(id) ? prev : new Map(prev).set(id, { url, width: img.naturalWidth, height: img.naturalHeight })));
      };
      img.src = url;
    }
    return () => {
      alive = false;
    };
  }, [key]);
  return pictures;
}

/** One sheet to scale, every card turned in its slot as the sheet raster turns it. */
function PackSheetSvg({
  facts,
  postcard,
  pack,
  cells,
  isBack = false,
  pictures,
  metas,
  label,
  pileLabel = null,
}: {
  facts: SheetProductLineFacts;
  postcard: PostcardFacts;
  pack: PostcardPackFacts;
  /** File per slot: an id, "" = printed without a picture yet (no preview / missing), null = blank slot. */
  cells: ReadonlyArray<string | null>;
  isBack?: boolean;
  pictures: ReadonlyMap<string, CardPicture>;
  /** «Точный размер, не ужимать»: the real sizes of the files. */
  metas: ReadonlyMap<string, FileMetaJson | null>;
  label: string;
  /** «Собрать в календарь»: the slots carry the numbers of the piles they give after the cut. */
  pileLabel?: ((n: number) => string) | null;
}): ReactElement {
  const g = postcard.preview;
  return (
    <svg viewBox={`0 0 ${g.sheetWidthCm} ${g.sheetHeightCm}`} className="h-36 w-auto shrink-0" role="img" aria-label={label}>
      <title>{label}</title>
      <rect x={0} y={0} width={g.sheetWidthCm} height={g.sheetHeightCm} fill="#ffffff" stroke="#6b7280" strokeWidth={0.1} />
      {cells.map((id, i) => {
        const w = g.slotWidthCm;
        const h = g.slotHeightCm;
        const x = g.marginXCm + (i % g.columns) * (w + g.gapCm);
        const y = g.marginYCm + Math.floor(i / g.columns) * (h + g.gapCm);
        const pic = id ? pictures.get(id) : undefined;
        // The grid is turned when the card's own footprint is (as frozen on the line).
        const rotated = Math.abs(facts.cardWidthCm - w) > 0.001;
        return (
          <g key={i}>
            {pic ? (
              <PackCardPicture
                picture={pic}
                slot={{ xCm: x, yCm: y, widthCm: w, heightCm: h, rotated }}
                laying={{
                  trim: { widthCm: facts.cardTrimWidthCm, heightCm: facts.cardTrimHeightCm },
                  bleedCm: (facts.cardWidthCm - facts.cardTrimWidthCm) / 2,
                  exactSize: pack.exactSize === true,
                  headUpBacks: pack.headUpBacks === true,
                  assembled: pack.assembly != null,
                }}
                sizeMm={fileRealSizeMm(id ? metas.get(id) : null)}
                isBack={isBack}
              />
            ) : null}
            <rect
              x={x}
              y={y}
              width={w}
              height={h}
              fill={id === null ? "#f9fafb" : pic ? "none" : "#ffe4e6"}
              stroke="#9ca3af"
              strokeWidth={0.06}
              strokeDasharray={id === null ? "0.3 0.2" : undefined}
            />
            {pileLabel ? (
              <g>
                <title>{pileLabel(i + 1)}</title>
                <circle cx={x + 1.8} cy={y + 1.8} r={1.5} fill="#111827" stroke="#ffffff" strokeWidth={0.15} />
                <text x={x + 1.8} y={y + 1.85} textAnchor="middle" dominantBaseline="middle" fontSize={2} fontWeight={700} fill="#ffffff">
                  {i + 1}
                </text>
              </g>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

/**
 * Board card (and «Весь заказ») of a postcard «Пакет файлов»: what the pack
 * is, its sheets one by one — front and back with every back at the place of
 * its own front — and the designs by set.
 */
export function PostcardPackBoardPreview({
  line,
  facts,
  postcard,
  pack,
}: {
  line: WorkshopBoardLine;
  facts: SheetProductLineFacts;
  postcard: PostcardFacts;
  pack: PostcardPackFacts;
}): ReactElement {
  const p = useLanguageStore((s) => s.t.postcardPackBoard);
  const openFile = useContext(OpenFileContext);
  const [page, setPage] = useState(0);
  const [all, setAll] = useState(false);
  const { ref, seen } = useSeen<HTMLDivElement>();
  const sheets = useMemo(() => numberedPackSheets(pack, facts.cardsPerSheet), [pack, facts.cardsPerSheet]);
  const groups = useMemo(() => postcardPackGroups(pack.cards), [pack]);
  const fileById = useMemo(() => new Map(line.files.map((f) => [f.id, f])), [line.files]);
  const at = Math.min(page, Math.max(0, sheets.length - 1));
  const sheet = sheets[at];
  const twoSided = pack.cards.some((c) => c.hasBack);

  const side = (back: boolean): Array<string | null> =>
    (sheet?.cells ?? []).map((i) => {
      const card = i == null ? null : pack.cards[i];
      if (!card || (back && !card.hasBack)) return null;
      return (back ? card.backId : card.frontId) ?? "";
    });
  const frontCells = side(false);
  const backCells = twoSided ? side(true) : null;
  const wanted = [...new Set([...frontCells, ...(backCells ?? [])].filter((id): id is string => Boolean(id)))];
  const pictures = useCardPictures(wanted, seen);
  const metaKey = pack.exactSize && seen ? wanted.join(",") : "";
  const metas = useFileMetaMap(useMemo(() => (metaKey ? metaKey.split(",") : []), [metaKey]));

  const multiSet = groups.length > 1;
  const book = postcardAssemblyFacts(pack);
  const setName = (g: string | null): string => (g === null ? p.mixedSheet : g || p.noSet);
  const sheetLabel = sheet ? p.sheetOf(sheet.from, sheet.to, facts.sheetsUsed) : "";
  // Cards run set by set: the first ones are the first sets.
  const listed = useMemo(() => {
    const inOrder = groups.map((group) => pack.cards.filter((c) => c.group === group));
    const firstOnes = new Set(inOrder.flat().slice(0, LISTED));
    return groups.map((group, i) => ({ group, cards: inOrder[i]!, first: inOrder[i]!.filter((c) => firstOnes.has(c)) }));
  }, [groups, pack]);

  const file = (f: WorkshopBoardFile | undefined): ReactElement =>
    f ? (
      <button
        type="button"
        className="min-w-0 truncate text-left hover:underline"
        title={f.fileName}
        onClick={() =>
          /^https?:\/\//i.test(f.fileUrl) ? window.open(f.fileUrl, "_blank", "noopener,noreferrer") : openFile({ id: f.id, name: f.fileName })
        }
      >
        {f.fileName}
      </button>
    ) : (
      <span className="font-medium text-red-700">{p.fileGone}</span>
    );

  return (
    <div ref={ref} className="min-w-0 basis-full space-y-1 text-[11px] text-gray-700" data-testid={`postcard-pack-${line.orderLineId}`}>
      <p className="font-semibold text-gray-900">
        {book ? p.assembly(book) : p.summary(pack.cards.length, groups.length, postcardPackPieces(pack.cards), facts.sheetsUsed)}
      </p>
      {/* A one-design sheet is printed N times from a one-sheet file; a pack holds every sheet already. */}
      <p
        className="rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-semibold text-sky-900"
        data-testid={`postcard-pack-print-once-${line.orderLineId}`}
      >
        {p.printOnce(facts.sheetsUsed)}
      </p>
      {pack.exactSize || pack.headUpBacks ? (
        <p className="flex flex-wrap gap-1" data-testid={`postcard-pack-chips-${line.orderLineId}`}>
          {([
            [pack.exactSize, p.exactSizeChip, p.exactSizeTitle],
            [pack.headUpBacks, p.headUpChip, p.headUpTitle],
          ] as const).map(([on, chip, title]) =>
            on ? (
              <span key={chip} title={title} className="rounded-full border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-900">
                {chip}
              </span>
            ) : null,
          )}
        </p>
      ) : null}
      {multiSet && !book ? <p className="text-gray-600">{pack.separateSets ? p.setsSeparate : p.setsMixed}</p> : null}
      {sheet ? (
        <>
          <div className="flex items-start gap-3" title={backCells ? p.backTitle : undefined}>
            <figure className="shrink-0">
              <PackSheetSvg facts={facts} postcard={postcard} pack={pack} cells={frontCells} pictures={pictures} metas={metas} label={`${sheetLabel} · ${p.front}`} pileLabel={book && facts.cardsPerSheet > 1 ? p.pile : null} />
              {backCells ? <figcaption className="text-center text-[10px] text-gray-500">{p.front}</figcaption> : null}
            </figure>
            {backCells ? (
              <figure className="shrink-0">
                <PackSheetSvg facts={facts} postcard={postcard} pack={pack} cells={backCells} isBack pictures={pictures} metas={metas} label={`${sheetLabel} · ${p.back}`} />
                <figcaption className="text-center text-[10px] text-gray-500">{p.back}</figcaption>
              </figure>
            ) : null}
          </div>
          <span className="flex flex-wrap items-center gap-1 text-gray-600" data-testid={`postcard-pack-pages-${line.orderLineId}`}>
            {sheets.length > 1 ? (
              <button
                type="button"
                className="rounded px-1 hover:bg-gray-100 disabled:opacity-30"
                disabled={at === 0}
                onClick={() => setPage(at - 1)}
                aria-label={p.prevSheet}
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
              </button>
            ) : null}
            <span className="tabular-nums">{sheetLabel}</span>
            {multiSet ? <span className="font-medium text-gray-800">· {setName(sheet.group)}</span> : null}
            {sheets.length > 1 ? (
              <button
                type="button"
                className="rounded px-1 hover:bg-gray-100 disabled:opacity-30"
                disabled={at >= sheets.length - 1}
                onClick={() => setPage(at + 1)}
                aria-label={p.nextSheet}
              >
                <ChevronRight className="h-3.5 w-3.5" aria-hidden />
              </button>
            ) : null}
          </span>
        </>
      ) : null}
      <ul className="space-y-1" data-testid={`postcard-pack-files-${line.orderLineId}`}>
        {listed.map(({ group, cards, first }) => {
          const shown = all ? cards : first;
          return (
            <li key={group}>
              {multiSet ? (
                <p className="text-gray-600">
                  <span className="font-medium text-gray-900 [overflow-wrap:anywhere]">{setName(group)}</span>
                  {" · "}
                  {p.setLine(cards.length, postcardPackPieces(cards), packSetSheets(sheets, group))}
                </p>
              ) : null}
              {shown.length > 0 ? (
                <ul className={cn("space-y-0.5", multiSet && "pl-2")}>
                  {shown.map((c, i) => (
                    <li key={i} className="flex gap-1.5">
                      <span className="flex min-w-0 flex-1 gap-1">
                        {file(c.frontId ? fileById.get(c.frontId) : undefined)}
                        {twoSided ? (
                          <span className="flex min-w-0 shrink items-baseline gap-1 text-gray-500">
                            <span className="shrink-0">/</span>
                            {c.hasBack ? file(c.backId ? fileById.get(c.backId) : undefined) : <span className="shrink-0">{p.noBack}</span>}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 tabular-nums">{p.copies(c.copies)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
      {pack.cards.length > LISTED ? (
        <button type="button" className="text-teal-700 underline" onClick={() => setAll(!all)}>
          {all ? p.collapse : p.showAll(pack.cards.length)}
        </button>
      ) : null}
      {twoSided ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-medium text-amber-900">{p.duplexHint}</p>
      ) : null}
      <p className="text-gray-500">{p.guillotineOnly}</p>
    </div>
  );
}

function clickDownload(url: string, fileName: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

interface PackPartJson {
  downloadUrl?: string;
  fileName?: string;
  message?: string;
  error?: string;
  part?: { fromPrintedSheet: number; toPrintedSheet: number; nextSheet: number | null; planHash: string };
}

/** What decides the sheets of a pack, without its file ids: a stopped download goes on only while it is the same. */
export function packPlanKey(facts: SheetProductLineFacts): string {
  const pack = facts.postcard?.pack;
  return pack
    ? JSON.stringify([facts.cardTrimWidthCm, facts.cardTrimHeightCm, facts.cardsPerSheet, facts.sheetsUsed, pack.separateSets, pack.assembly ?? null, pack.exactSize ?? false, pack.headUpBacks ?? false, pack.cards.map((c) => [c.copies, c.group, c.hasBack])])
    : "";
}

/**
 * «Скачать макет» of a pack: the server builds a big one in several files,
 * asked for one after another; an error in the middle keeps what is already
 * downloaded and the button goes on from there. Once the last file is there a
 * waiting line moves to «Печатается» (`onPrinted`), as the one-design sheet does.
 */
export function PostcardPackDownloadButton({
  line,
  held,
  onPrinted,
}: {
  line: WorkshopBoardLine;
  /** «Нужен макет»: nothing to print until the file is replaced. */
  held: boolean;
  onPrinted: () => Promise<void>;
}): ReactElement {
  const t = useLanguageStore((s) => s.t);
  const p = t.postcardPackBoard;
  const [busyPart, setBusyPart] = useState<number | null>(null);
  const [stopped, setResume] = useState<{ fromSheet: number; planHash: string; printedSheet: number; files: number; planKey: string } | null>(null);
  // The pack was edited since: what is left of the old one is no use.
  const planKey = line.facts.kind === "sheet_product" ? packPlanKey(line.facts.data) : "";
  const resume = stopped?.planKey === planKey ? stopped : null;
  const [filesDone, setFilesDone] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const pack = line.facts.kind === "sheet_product" ? line.facts.data.postcard?.pack : null;
  const book = pack ? postcardAssemblyFacts(pack) : null;
  const perSheet = line.facts.kind === "sheet_product" ? line.facts.data.cardsPerSheet : 1;
  const blocked =
    line.files.length === 0 || isLegacyBoardLine(line.orderLineId) ? p.noFile : held ? t.layoutIssue.sheetDownloadHeld : null;

  async function download(): Promise<void> {
    let next: number | null = resume?.fromSheet ?? 0;
    let files = resume?.files ?? 0;
    let planHash = resume?.planHash;
    setError(null);
    setFilesDone(0);
    try {
      while (next != null) {
        setBusyPart(files + 1);
        const res: Response = await fetch(SHEET_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ orderLineId: line.orderLineId, fromSheet: next, ...(next > 0 ? { planHash } : {}) }),
        });
        const body = (await res.json().catch(() => null)) as PackPartJson | null;
        if (!res.ok || !body?.downloadUrl || !body.fileName || !body.part) {
          // Edited while it was downloading: from the beginning, and the board shows the new pack.
          if (body?.error === "postcard_pack_changed") {
            setResume(null);
            void useWorkshopBoardStore.getState().fetch(true).catch(() => {});
          }
          setError(body?.message ?? p.failed);
          return;
        }
        clickDownload(body.downloadUrl, body.fileName);
        files += 1;
        next = body.part.nextSheet;
        planHash = body.part.planHash;
        setResume(next == null ? null : { fromSheet: next, planHash, printedSheet: body.part.toPrintedSheet + 1, files, planKey });
      }
      setFilesDone(files);
      await onPrinted();
    } catch {
      setError(p.failed);
    } finally {
      setBusyPart(null);
    }
  }

  return (
    <>
      <span title={blocked ?? p.downloadTitle} className="inline-flex">
        <Button
          variant="outline"
          size="sm"
          type="button"
          disabled={busyPart != null || blocked != null}
          data-testid={`postcard-pack-download-${line.orderLineId}`}
          onClick={() => void download()}
          className="h-7 px-2 text-xs disabled:pointer-events-none"
        >
          {busyPart != null ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />}
          {busyPart != null ? (busyPart > 1 ? p.buildingPart(busyPart) : p.building) : resume ? p.resume(resume.printedSheet) : p.download}
        </Button>
      </span>
      {blocked ? <p className="mt-1 text-[11px] text-amber-800">{blocked}</p> : null}
      {book ? (
        <ol
          className="mt-1 list-decimal space-y-0.5 rounded-md border border-sky-200 bg-sky-50 py-1 pl-5 pr-1.5 text-[11px] text-sky-950"
          data-testid={`postcard-pack-assembly-steps-${line.orderLineId}`}
        >
          {p.assemblySteps(book, perSheet).map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      ) : null}
      {filesDone > 1 ? <p className="mt-1 text-[11px] text-gray-700">{p.partsDone(filesDone, line.facts.kind === "sheet_product" ? line.facts.data.sheetsUsed : 0)}</p> : null}
      {error ? <p className="mt-1 text-[11px] text-red-600">{error}</p> : null}
    </>
  );
}

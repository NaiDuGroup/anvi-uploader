"use client";

import { useMemo, useRef, useState } from "react";
import { FILLERS_URL, fillerFetch } from "@/app/admin/_components/library/fillers/fillersClient";
import {
  fillLeftovers,
  fillerAreas,
  fillerLayoutSignature,
  fillerParts,
  fillerReplacements,
  fillersOnPart,
  type FillResult,
  type FillerDesignCandidate,
  type FillerLayout,
  type FillerPiece,
} from "@/lib/lfFillers/fillerPack";
import {
  lfFillerFootprint,
  lfFillerKindOfMaterial,
  type LfFillerDesignJson,
  type LfFillerPrintRequest,
  type LfFillerPrintResult,
} from "@/lib/lfFillers/fillerTypes";
import type { GroupTilePackResult } from "@/lib/largeFormat/groupTilePack";
import type { LayoutPdfPage } from "@/lib/largeFormat/rollLayoutParts";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { dropPendingPrint, readPendingPrints, savePendingPrint, type PendingFillerPrint } from "./fillerPending";

interface FillState {
  /** Client layout the pieces were placed for. */
  signature: string;
  pieces: FillerPiece[];
  designs: LfFillerDesignJson[];
  /** Identity of this print: counted once on the server whatever happens on the way. */
  printId: string;
  /** Pieces that went into a downloaded PDF, and the parts downloaded with them. */
  downloaded: { pieces: string; parts: number[] } | null;
  /** Already on the shelf: the pieces are locked, a new print starts from «Убрать всё». */
  counted: boolean;
}

export type FillerDownloadStatus = "none" | "partial" | "changed" | "full";

export type FillerNotice = "layout_changed" | Exclude<FillResult["reason"], null> | { error: string } | null;

/** A count that needs the operator's word first. */
export interface FillerAsk {
  request: LfFillerPrintRequest;
  why: "download" | "repeat";
  countedAt?: string;
  countedBy?: string | null;
}

const candidates = (designs: readonly LfFillerDesignJson[]): FillerDesignCandidate[] =>
  designs.map((d) => ({ id: d.id, title: d.title, stockLimit: d.stockLimit, onShelf: d.onShelf, ...lfFillerFootprint(d) }));

const piecesKey = (pieces: readonly FillerPiece[]) =>
  JSON.stringify(pieces.map((p) => [p.designId, p.partIndex, p.xCm, p.yCm, p.rotated]));

function countItems(pieces: readonly FillerPiece[]): LfFillerPrintRequest["items"] {
  const counts = new Map<string, number>();
  for (const p of pieces) counts.set(p.designId, (counts.get(p.designId) ?? 0) + 1);
  return [...counts].map(([designId, n]) => ({ designId, pieces: n }));
}

/**
 * «Заполнить остатки» of the roll layout window: own pieces in the free spots,
 * their place in the part PDFs and the count after printing. Off (`kind` null)
 * on every material but oracal, canvas and photo paper.
 */
export function useLayoutFillers({
  materialLabel,
  result,
  layoutParts,
  orderLineIds,
}: {
  materialLabel: string;
  result: GroupTilePackResult;
  layoutParts: readonly LayoutPdfPage[];
  orderLineIds: readonly string[];
}) {
  const d = useLanguageStore((s) => s.t.lfFillers);
  const kind = lfFillerKindOfMaterial(materialLabel);
  const layout = useMemo(
    (): FillerLayout => ({
      placements: result.placements,
      printableWidthCm: result.printableWidthCm,
      totalAlongCm: result.totalAlongCm,
      gapCm: result.gapCm,
      parts: kind ? fillerParts(result.placements, layoutParts, result.totalAlongCm) : [],
    }),
    [kind, result, layoutParts],
  );
  const signature = useMemo(() => (kind ? fillerLayoutSignature(layout, kind) : ""), [kind, layout]);

  const [state, setState] = useState<FillState | null>(null);
  const [notice, setNotice] = useState<FillerNotice>(null);
  const [filling, setFilling] = useState(false);
  const [counting, setCounting] = useState(false);
  const [countError, setCountError] = useState<string | null>(null);
  const [ask, setAsk] = useState<FillerAsk | null>(null);
  const [pending, setPending] = useState<PendingFillerPrint[]>(() => readPendingPrints());
  const [countResult, setCountResult] = useState<LfFillerPrintResult | null>(null);
  const fillingRef = useRef(false);
  const countingRef = useRef(false);

  // The client layout changed: fillers placed for the old one may overlap it now.
  if (state && state.signature !== signature) {
    setState(null);
    setCountError(null);
    setAsk(null);
    setNotice(state.counted ? null : "layout_changed");
  }
  const live = state && state.signature === signature ? state : null;
  const pieces = useMemo(() => live?.pieces ?? [], [live]);
  const designs = useMemo(() => candidates(live?.designs ?? []), [live?.designs]);
  const designById = useMemo(() => new Map((live?.designs ?? []).map((x) => [x.id, x])), [live?.designs]);
  const locked = live?.counted ?? false;

  const setPieces = (next: FillerPiece[]) => {
    setCountError(null);
    setCountResult(null);
    setNotice(null);
    setState((prev) => (prev && next.length > 0 ? { ...prev, pieces: next } : null));
  };

  const fill = async () => {
    if (!kind || locked || fillingRef.current || countingRef.current) return;
    fillingRef.current = true;
    setFilling(true);
    setNotice(null);
    setCountError(null);
    setCountResult(null);
    // Fresh counts every time: another layout may have been counted meanwhile.
    const res = await fillerFetch<{ items: LfFillerDesignJson[] }>(`${FILLERS_URL}?kind=${kind}`);
    fillingRef.current = false;
    setFilling(false);
    if (!res.ok) return setNotice({ error: res.error });
    const filled = fillLeftovers(layout, candidates(res.data.items), pieces);
    setNotice(filled.reason);
    if (filled.pieces.length === 0) return;
    setState({
      signature,
      pieces: filled.pieces,
      // Designs archived meanwhile keep their title for the pieces already placed.
      designs: [...res.data.items, ...(live?.designs ?? []).filter((x) => !res.data.items.some((i) => i.id === x.id))],
      printId: live?.printId ?? crypto.randomUUID(),
      downloaded: live?.downloaded ?? null,
      counted: false,
    });
  };

  const requestFor = (printId: string, counted: readonly FillerPiece[]): LfFillerPrintRequest => ({
    printId,
    materialLabel,
    orderLineIds: [...orderLineIds],
    tileIds: layout.placements.map((p) => p.tileId),
    items: countItems(counted),
  });

  const downloadStatus = ((): FillerDownloadStatus => {
    if (!live?.downloaded) return "none";
    if (live.downloaded.pieces !== piecesKey(pieces)) return "changed";
    return pieces.every((p) => live.downloaded!.parts.includes(p.partIndex)) ? "full" : "partial";
  })();

  /** The PDFs of these parts were handed to the operator: remember what is on them. */
  const markDownloaded = (partIndexes: readonly number[]) => {
    if (!live || !kind || pieces.length === 0 || live.counted) return;
    const key = piecesKey(pieces);
    const before = live.downloaded?.pieces === key ? live.downloaded.parts : [];
    const parts = [...new Set([...before, ...partIndexes])];
    // The pieces may have been edited while the PDF was being built: only the download is noted.
    setState((prev) => (prev?.printId === live.printId ? { ...prev, downloaded: { pieces: key, parts } } : prev));
    const onPdf = pieces.filter((p) => parts.includes(p.partIndex));
    if (onPdf.length === 0) return;
    setPending(savePendingPrint({ request: requestFor(live.printId, onPdf), kind, savedAt: new Date().toISOString() }));
  };

  const send = async (request: LfFillerPrintRequest) => {
    if (countingRef.current) return;
    countingRef.current = true;
    setCounting(true);
    setCountError(null);
    const res = await fillerFetch<LfFillerPrintResult>("/api/workshop-board/filler-print", {
      method: "POST",
      body: JSON.stringify(request),
    });
    countingRef.current = false;
    setCounting(false);
    setAsk(null);
    if (res.ok) {
      setPending(dropPendingPrint(request.printId));
      setCountResult(res.data);
      setState((prev) => (prev?.printId === request.printId ? { ...prev, counted: true } : prev));
      return;
    }
    if (res.code === "repeat_layout") {
      setAsk({
        request: { ...request, confirmRepeat: true },
        why: "repeat",
        countedAt: res.body.countedAt as string,
        countedBy: res.body.countedBy as string | null,
      });
      return;
    }
    setCountError(res.answered ? res.error : d.noAnswer);
  };

  return {
    kind,
    pieces,
    designById,
    areas: kind ? fillerAreas(layout, pieces) : null,
    notice,
    filling,
    locked,
    /** Tiles may be replaced or removed now. */
    editable: !locked && !filling && !counting,
    fill,
    clear: () => setPieces([]),
    remove: (tileId: string) => setPieces(pieces.filter((p) => p.tileId !== tileId)),
    replace: (piece: FillerPiece) => setPieces(pieces.map((p) => (p.tileId === piece.tileId ? piece : p))),
    replacementsFor: (tileId: string) => fillerReplacements(layout, designs, pieces, tileId),
    onPart: (index: number) => (pieces.length > 0 ? fillersOnPart(pieces, layout.parts[index]!, index) : []),
    markDownloaded,
    downloadStatus,
    counting,
    countError,
    countResult,
    ask,
    cancelAsk: () => setAsk(null),
    confirmAsk: () => {
      if (ask) void send(ask.request);
    },
    /** «Напечатано»: asks first when the downloaded PDF is not what the window shows. */
    count: () => {
      if (!live || locked || pieces.length === 0) return;
      const request = requestFor(live.printId, pieces);
      if (downloadStatus === "full") void send(request);
      else setAsk({ request, why: "download" });
    },
    pending: pending.filter((p) => p.kind === kind && p.request.printId !== live?.printId),
    countPending: (p: PendingFillerPrint) => void send(p.request),
    dropPending: (p: PendingFillerPrint) => setPending(dropPendingPrint(p.request.printId)),
  };
}

export type LayoutFillers = ReturnType<typeof useLayoutFillers>;

"use client";

import Konva from "konva";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Group, Image as KonvaImage, Layer, Line, Rect, Shape, Stage, Text, Transformer } from "react-konva";
import {
  PHOTO_EDGE_SHAPE,
  rectsIntersect,
  layerBounds,
  panCrop,
  updateLayer,
  type Rect as BoxMm,
  type StudioDoc,
  type StudioImageLayer,
  type StudioLayer,
  type StudioSurface,
} from "@/lib/studio/document";
import { addToSelection, dropFromSelection, groupIds, idsInBox, moveLayers, replaceLayers, reshaped, selectionBounds, turnLayers } from "@/lib/studio/group";
import { orientedSize } from "@/lib/studio/photoEdit";
import { readableInk } from "@/lib/studio/contrast";
import { printedSurface, samplesNotPrinted } from "@/lib/studio/walkInPrint";
import { fitTextBox } from "@/lib/studio/fonts";
import { drawArtHit } from "@/lib/studio/graphicDraw";
import { drawLayerLocal, type StudioRenderAssets } from "@/lib/studio/render";
import { canvasMargin, fitCanvas, selectionPadding, type CanvasReserve } from "@/lib/studio/canvasFit";
import { mugViewZones } from "@/lib/studio/mugViews";
import { snapBox, snapTargets, type SnapLine } from "@/lib/studio/snap";
import type { StudioSurfaceSpec } from "@/lib/studio/surfaces";
import { traceHeart } from "@/lib/puzzle/puzzleShape";

/**
 * The Studio canvas (react-konva). The world group is in millimetres of the
 * print area; every layer is a Konva `Shape` that draws itself with the same
 * renderer as the print export (`drawLayerLocal`), so the canvas is exactly
 * the print file plus the guides drawn on top (print area, trim margin, safe
 * zone, mug handle and seam), which are never exported.
 *
 * Redraws only when React re-renders it (a document, selection, view or
 * asset change): nothing runs per frame.
 */

export interface StudioCanvasLabels {
  /** Bleed band label (background runs into it). */
  bleed: string;
  /** The red line's label. */
  cutLine?: string;
  safeZone: string;
  handle: string;
  seam: string;
  center: string;
  photoPlaceholder: string;
  /** Mug: names of the three wrap zones (left / centre / right), drawn faintly under the strip. */
  zones?: readonly [string, string, string];
  /** Thermos: «Capac», drawn at the lid end of the strip (with a dark bar). No safe-zone name then: it would lie on the design. */
  lid?: string;
}

export interface StudioCanvasProps {
  doc: StudioDoc;
  spec: StudioSurfaceSpec;
  assets: StudioRenderAssets;
  /** Changes when photos / fonts finished loading: redraw. */
  redrawKey: number;
  /** What is picked, bottom first: none, one layer, or several (a group is all of its layers). */
  selectedIds: readonly string[];
  onSelect: (ids: string[]) => void;
  /** Touch screens have no Shift: every tap adds to what is picked, or takes it out. */
  adding?: boolean;
  /** A finished edit (`tag` coalesces steps of one gesture). */
  onChange: (doc: StudioDoc, tag?: string) => void;
  /** Product surface colour shown under a transparent design (not exported). */
  productColor: string | null;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  /** Crop mode for the selected photo: drags pan the photo inside its mask. */
  cropMode: boolean;
  labels: StudioCanvasLabels;
  /** Tap on an empty photo placeholder. */
  onRequestPhoto: (layerId: string) => void;
  /** Double click / double tap on a text. */
  onEditText: (layerId: string) => void;
  /** A photo file dropped on the canvas (onto a layer or the empty area). */
  onDropFile?: (file: File, layerId: string | null) => void;
  /** Bigger handles (touch screens). */
  touch?: boolean;
  /** Corner taken by a floating card (the 3D preview dock): the print area is fitted clear of it. */
  reserve?: CanvasReserve | null;
  /**
   * The product drawn around the print area (apparel: the garment, the zone sits on it at its press
   * position), in mm of the print area (x / y may be negative). Never exported. With it the product colour
   * rectangle is not drawn and the view fits `fit` (default: the backdrop) instead of the print area.
   */
  backdrop?: StudioCanvasBackdrop | null;
  /** Part of the print area shown at zoom 100 % (thermos: the design on its tall narrow strip); the rest is reached by dragging or zooming out. */
  viewArea?: { x: number; y: number; w: number; h: number } | null;
}

export interface StudioCanvasBackdrop {
  image: CanvasImageSource | null;
  x: number;
  y: number;
  w: number;
  h: number;
  /** What the view fits at zoom 100 % (mm of the print area); default the whole backdrop. */
  fit?: { x: number; y: number; w: number; h: number };
  /**
   * The backdrop with the design already printed on it (apparel photo: shaded,
   * bent with the folds), same rect: drawn OVER the layers while nothing is
   * selected, so the resting view is the realistic one; selecting / dragging
   * shows the flat, live layers again.
   */
  overlay?: CanvasImageSource | null;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 6;
const SNAP_PX = 6;
const MARGIN_PX = 30;
const BLUE = "#2f6fed";
const MAGENTA = "#d63384";
const RED = "#c0392b";

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
}

/** Shift, Ctrl or ⌘: add to what is picked. */
const holdsKey = (e: MouseEvent): boolean => e.shiftKey || e.ctrlKey || e.metaKey;

type NativeCtx = CanvasRenderingContext2D;
const nativeOf = (ctx: Konva.Context): NativeCtx => (ctx as unknown as { _context: NativeCtx })._context;

function touchDist(a: Touch, b: Touch): number {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}
function touchAngle(a: Touch, b: Touch): number {
  return (Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX) * 180) / Math.PI;
}

export function StudioCanvas(props: StudioCanvasProps) {
  const { doc, spec, assets, redrawKey, selectedIds, adding = false, onSelect, onChange, productColor, zoom, onZoomChange, cropMode, labels, touch, backdrop = null } = props;
  const selectedId: string | null = selectedIds.length === 1 ? selectedIds[0]! : null;
  const several: boolean = selectedIds.length > 1;
  /** The heart puzzle: its cut line and the dimmed corners instead of the rectangles. */
  const heart: boolean = spec.shape === "heart";
  const surface: StudioSurface = doc.surfaces.find((s) => s.id === spec.id) ?? doc.surfaces[0]!;
  const unprinted: ReadonlySet<string> = useMemo(() => {
    if (!samplesNotPrinted(spec, doc.templateId)) return new Set<string>();
    const ink = new Set(printedSurface(surface).layers.map((l) => l.id));
    // (A card waiting for its photo is drawn with the empty spot.)
    return new Set(surface.layers.filter((l) => !ink.has(l.id) && l.name !== PHOTO_EDGE_SHAPE).map((l) => l.id));
  }, [spec, doc.templateId, surface]);
  /** A faint hint would be lost on a picture. */
  const overPhoto = (l: StudioLayer): boolean => surface.layers.some((x) => x.kind === "image" && x.src != null && !x.hidden && rectsIntersect(layerBounds(x), layerBounds(l)));
  const W: number = surface.widthMm;
  const H: number = surface.heightMm;

  // ─── Size + view ───────────────────────────────────────────────────────
  const boxRef = useRef<HTMLDivElement>(null);
  const [liveSize, setSize] = useState({ w: 0, h: 0 });
  // Picking a layer opens toolbars and panels beside the canvas. While a finger or the mouse button is down the view
  // stays as it was at the press: resized under the pointer, the layer being dragged would jump by the difference.
  const liveView = { size: liveSize, reserve: props.reserve, viewArea: props.viewArea ?? null };
  const [held, setHeld] = useState<typeof liveView | null>(null);
  const { size, reserve, viewArea } = held ?? liveView;
  const hold = () => setHeld((h) => h ?? liveView);
  const holding: boolean = held != null;
  useEffect(() => {
    if (!holding) return;
    const release = (e: Event) => {
      // Until the last finger is up.
      if ("touches" in e && (e as TouchEvent).touches.length > 0) return;
      setHeld(null);
    };
    const events = ["mouseup", "touchend", "touchcancel", "blur"] as const;
    for (const e of events) window.addEventListener(e, release);
    return () => {
      for (const e of events) window.removeEventListener(e, release);
    };
  }, [holding]);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    Konva.pixelRatio = Math.min(2, window.devicePixelRatio || 1);
    Konva.hitOnDragEnabled = true;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const [panRaw, setPan] = useState({ x: 0, y: 0 });
  // The strip runs out of the view: it can be dragged at any zoom.
  const canPan: boolean = zoom > 1 || viewArea != null;
  const pan = canPan ? panRaw : { x: 0, y: 0 };
  const viewKey: string = viewArea ? `${viewArea.x.toFixed(1)}:${viewArea.y.toFixed(1)}:${viewArea.w.toFixed(1)}:${viewArea.h.toFixed(1)}` : "";
  const [pannedView, setPannedView] = useState(viewKey);
  if (pannedView !== viewKey) {
    setPannedView(viewKey);
    if (viewArea) setPan({ x: 0, y: 0 });
  }
  // The area fitted at zoom 100 %: the print area, or (apparel) the garment around it.
  const area = backdrop ? (backdrop.fit ?? { x: backdrop.x, y: backdrop.y, w: backdrop.w, h: backdrop.h }) : (viewArea ?? { x: 0, y: 0, w: W, h: H });
  const margin: number = backdrop ? Math.min(MARGIN_PX, 12) : canvasMargin({ w: area.w, h: area.h }, !!touch, MARGIN_PX);
  const placed = size.w > 0 && size.h > 0 ? fitCanvas(size, { w: area.w, h: area.h }, margin, reserve) : { fit: 1, cx: size.w / 2, cy: size.h / 2 };
  const scale: number = placed.fit * zoom;
  const ox: number = placed.cx - (area.x + area.w / 2) * scale + pan.x;
  const oy: number = placed.cy - (area.y + area.h / 2) * scale + pan.y;

  // ─── Selection / transformer ───────────────────────────────────────────
  const nodes = useRef(new Map<string, Konva.Shape>());
  const trRef = useRef<Konva.Transformer>(null);
  const selected: StudioLayer | null = surface.layers.find((l) => l.id === selectedId) ?? null;
  const pickedLayers: StudioLayer[] = useMemo(() => surface.layers.filter((l) => selectedIds.includes(l.id)), [surface, selectedIds]);
  /** One locked layer holds all that is picked with it. */
  const fixed: boolean = pickedLayers.some((l) => l.locked);
  useEffect(() => {
    const tr = trRef.current;
    if (!tr) return;
    const on = fixed || cropMode ? [] : pickedLayers.flatMap((l) => (l.hidden ? [] : (nodes.current.get(l.id) ?? [])));
    tr.nodes(on);
    // Several: the one under the finger leads and takes the others along (`onDragMove`), so that they stick to the guides
    // as one. Konva's own way starts a drag of each.
    if (on.length > 1) for (const n of on) n.off(`dragstart.tr-konva${tr._id}`);
    tr.getLayer()?.batchDraw();
  }, [pickedLayers, fixed, cropMode, doc, scale, redrawKey]);

  // ─── Arrow keys nudge the selection: 1 px of the screen, Shift 10 px (one undo step per run) ──
  const nudgeRef = useRef({ doc, surfaceId: surface.id, picked: pickedLayers, fixed, scale, onChange });
  useEffect(() => {
    nudgeRef.current = { doc, surfaceId: surface.id, picked: pickedLayers, fixed, scale, onChange };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!dir || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      // Not while typing (the text field, inputs, sliders, selects).
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable || el.closest('[role="slider"],[role="radiogroup"],[role="tablist"],[role="listbox"],[role="menu"],[role="dialog"]'))) return;
      // Not under an open dialog (the 3D preview, the quality list).
      if (document.querySelector('[aria-modal="true"]')) return;
      const { doc: d, surfaceId, picked: ls, fixed: held, scale: sc, onChange: change } = nudgeRef.current;
      if (held || sc <= 0 || !ls.some((l) => !l.hidden)) return;
      e.preventDefault();
      const step: number = (e.shiftKey ? 10 : 1) / sc;
      const ids: string[] = ls.map((l) => l.id);
      change(moveLayers(d, surfaceId, ids, dir[0]! * step, dir[1]! * step), `nudge:${ids.join()}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ─── Snapping guides while dragging ────────────────────────────────────
  const [guides, setGuides] = useState<{ x: SnapLine[]; y: SnapLine[] }>({ x: [], y: [] });
  const wasCentered = useRef(false);
  /** The picked layers are being dragged, turned or resized: their outlines wait. */
  const [busy, setBusy] = useState(false);
  const targetsFor = useCallback(
    (ids: readonly string[]) =>
      snapTargets(
        surface,
        surface.layers.filter((l) => !ids.includes(l.id) && !l.hidden).map((l) => layerBounds(l)),
      ),
    [surface],
  );

  const onDragMove = (l: StudioLayer, e: Konva.KonvaEventObject<DragEvent>) => {
    const node = e.target;
    const x: number = node.x() - l.w / 2;
    const y: number = node.y() - l.h / 2;
    const along: boolean = several && selectedIds.includes(l.id);
    const all: BoxMm | null = along ? selectionBounds(pickedLayers) : null;
    const bounds: BoxMm = all ? { ...all, x: all.x + x - l.x, y: all.y + y - l.y } : layerBounds({ x, y, w: l.w, h: l.h, rotation: node.rotation() });
    const s = snapBox(bounds, targetsFor(along ? selectedIds : [l.id]), SNAP_PX / scale);
    node.x(node.x() + s.dx);
    node.y(node.y() + s.dy);
    if (along) {
      const [dx, dy]: [number, number] = [node.x() - l.w / 2 - l.x, node.y() - l.h / 2 - l.y];
      for (const o of pickedLayers) if (o.id !== l.id) nodes.current.get(o.id)?.position({ x: o.x + o.w / 2 + dx, y: o.y + o.h / 2 + dy });
    }
    setGuides(s.guides);
    if (s.centered && !wasCentered.current && touch) navigator.vibrate?.(10);
    wasCentered.current = s.centered;
  };
  const onDragEnd = (l: StudioLayer, e: Konva.KonvaEventObject<DragEvent>) => {
    const node = e.target;
    setGuides({ x: [], y: [] });
    wasCentered.current = false;
    setBusy(false);
    const ids: readonly string[] = selectedIds.includes(l.id) ? selectedIds : [l.id];
    onChange(moveLayers(doc, surface.id, ids, node.x() - l.w / 2 - l.x, node.y() - l.h / 2 - l.y), `move:${ids.join()}`);
  };

  /** The layer as the handles left its node (whose scale goes into the size). */
  const fromNode = (l: StudioLayer): StudioLayer => {
    const node = nodes.current.get(l.id);
    if (!node) return l;
    const [sx, sy]: [number, number] = [Math.abs(node.scaleX()), Math.abs(node.scaleY())];
    node.scaleX(1);
    node.scaleY(1);
    return reshaped(l, { cx: node.x(), cy: node.y(), rotation: Math.round(node.rotation() * 100) / 100, sx, sy }, fitTextBox);
  };
  const onTransformEnd = () => {
    setBusy(false);
    onChange(replaceLayers(doc, surface.id, pickedLayers.filter((l) => !l.hidden).map(fromNode)), `transform:${selectedIds.join()}`);
  };

  // ─── Crop mode: drag pans the photo inside its mask, wheel / pinch zooms it ──
  const cropDrag = useRef<{ x: number; y: number; layer: StudioImageLayer } | null>(null);
  const cropBy = (layer: StudioImageLayer, dxPx: number, dyPx: number) => {
    if (!layer.src) return;
    const rot: number = (-layer.rotation * Math.PI) / 180;
    const dx: number = dxPx / scale;
    const dy: number = dyPx / scale;
    const lx: number = dx * Math.cos(rot) - dy * Math.sin(rot);
    const ly: number = dx * Math.sin(rot) + dy * Math.cos(rot);
    onChange(updateLayer(doc, layer.id, { crop: panCrop(layer, orientedSize(layer.src).w, orientedSize(layer.src).h, lx, ly) }), `crop:${layer.id}`);
  };
  const zoomCrop = (layer: StudioImageLayer, factor: number) => {
    const zoomV: number = Math.max(1, Math.min(10, layer.crop.zoom * factor));
    onChange(updateLayer(doc, layer.id, { crop: { ...layer.crop, zoom: zoomV } }), `cropzoom:${layer.id}`);
  };

  // ─── A press on a layer: its group is picked, or added to what is ───────
  /** The press adds, and whether the layer was picked before it: decided on release, a drag in between moves all. */
  const pressed = useRef({ more: false, was: false });
  const press = (l: StudioLayer, more: boolean) => {
    const was: boolean = selectedIds.includes(l.id);
    pressed.current = { more, was };
    if (was) return;
    onSelect(more ? addToSelection(surface.layers, selectedIds, l.id) : groupIds(surface.layers, l.id));
  };
  const release = (l: StudioLayer) => {
    const { more, was } = pressed.current;
    if (more) {
      if (was) onSelect(dropFromSelection(surface.layers, selectedIds, l.id));
      return;
    }
    if (several && was) onSelect(groupIds(surface.layers, l.id));
    if (l.kind === "image" && !l.src && !l.locked) props.onRequestPhoto(l.id);
  };
  /** Twice on a layer: a text is written, a layer of a group is picked on its own. */
  const openLayer = (l: StudioLayer) => {
    if (l.kind === "text") props.onEditText(l.id);
    else if (l.group) onSelect([l.id]);
  };

  // ─── Pointer on the stage: pan the view, crop drag ─────────────────────
  const panDrag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const [marquee, setMarquee] = useState<{ from: { x: number; y: number }; to: { x: number; y: number }; base: readonly string[] } | null>(null);
  const marqueeBox: BoxMm | null = marquee
    ? { x: Math.min(marquee.from.x, marquee.to.x), y: Math.min(marquee.from.y, marquee.to.y), w: Math.abs(marquee.to.x - marquee.from.x), h: Math.abs(marquee.to.y - marquee.from.y) }
    : null;
  const marqueeEnd = useRef<() => void>(() => {});
  useEffect(() => {
    marqueeEnd.current = () => {
      setMarquee(null);
      if (!marquee || !marqueeBox || Math.max(marqueeBox.w, marqueeBox.h) * scale < 4) return;
      const ids: string[] = idsInBox(surface, marqueeBox);
      onSelect(ids.reduce<string[]>((all, id) => addToSelection(surface.layers, all, id), [...marquee.base]));
    };
  });
  const drawing: boolean = marquee != null;
  useEffect(() => {
    if (!drawing) return;
    // Let go outside the canvas counts too.
    const up = () => marqueeEnd.current();
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
  }, [drawing]);
  const onStageDown = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    const t = e.target;
    const isEmpty: boolean = t === t.getStage() || t.name() === "bg";
    const pos = e.target.getStage()?.getPointerPosition();
    if (!pos) return;
    if (cropMode && selected?.kind === "image" && (t.id() === selected.id || isEmpty)) {
      cropDrag.current = { x: pos.x, y: pos.y, layer: selected };
      return;
    }
    if (isEmpty) {
      const evt = e.evt;
      const mouse: boolean = !("touches" in evt);
      const more: boolean = !("touches" in evt) && holdsKey(evt);
      if (!("touches" in evt) && evt.button !== 0) return;
      // The mouse draws a box round what is to be picked; where dragging moves the view, with Shift.
      if (mouse && (more || !canPan)) {
        if (!more) onSelect([]);
        const at = { x: (pos.x - ox) / scale, y: (pos.y - oy) / scale };
        setMarquee({ from: at, to: at, base: more ? selectedIds : [] });
        return;
      }
      onSelect([]);
      if (canPan) panDrag.current = { x: pos.x, y: pos.y, px: pan.x, py: pan.y };
    }
  };
  const onStageMove = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    const pos = e.target.getStage()?.getPointerPosition();
    if (!pos || pinch.current) return;
    if (cropDrag.current) {
      const c = cropDrag.current;
      const cur = surface.layers.find((l) => l.id === c.layer.id);
      if (cur?.kind === "image") cropBy(cur, pos.x - c.x, pos.y - c.y);
      cropDrag.current = { ...c, x: pos.x, y: pos.y };
      return;
    }
    if (marquee) {
      setMarquee({ ...marquee, to: { x: (pos.x - ox) / scale, y: (pos.y - oy) / scale } });
      return;
    }
    if (panDrag.current) {
      const p = panDrag.current;
      setPan({ x: p.px + pos.x - p.x, y: p.py + pos.y - p.y });
    }
  };
  const onStageUp = () => {
    cropDrag.current = null;
    panDrag.current = null;
  };

  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    if (cropMode && selected?.kind === "image") {
      e.evt.preventDefault();
      zoomCrop(selected, e.evt.deltaY < 0 ? 1.06 : 1 / 1.06);
      return;
    }
    if (e.evt.ctrlKey || e.evt.metaKey) {
      e.evt.preventDefault();
      onZoomChange(clampZoom(zoom * (e.evt.deltaY < 0 ? 1.08 : 1 / 1.08)));
    } else if (viewArea) {
      e.evt.preventDefault();
      setPan({ x: pan.x - e.evt.deltaX, y: pan.y - e.evt.deltaY });
    }
  };

  // ─── Two fingers: pinch + rotate the selected layer (or the view) ──────
  const pinch = useRef<{ d: number; a: number; layers: StudioLayer[]; zoom: number } | null>(null);
  const onTouchStart = (e: Konva.KonvaEventObject<TouchEvent>) => {
    const ts = e.evt.touches;
    if (ts.length !== 2) return;
    e.evt.preventDefault();
    nodes.current.forEach((n) => n.isDragging() && n.stopDrag());
    cropDrag.current = null;
    panDrag.current = null;
    const usable: StudioLayer[] = fixed ? [] : pickedLayers.filter((l) => !l.hidden);
    pinch.current = { d: touchDist(ts[0]!, ts[1]!), a: touchAngle(ts[0]!, ts[1]!), layers: usable, zoom };
  };
  const onTouchMove = (e: Konva.KonvaEventObject<TouchEvent>) => {
    const ts = e.evt.touches;
    const p = pinch.current;
    if (!p || ts.length !== 2) return;
    e.evt.preventDefault();
    const k: number = touchDist(ts[0]!, ts[1]!) / Math.max(1, p.d);
    const da: number = touchAngle(ts[0]!, ts[1]!) - p.a;
    const l: StudioLayer | undefined = p.layers[0];
    if (!l) {
      onZoomChange(clampZoom(p.zoom * k));
      return;
    }
    if (p.layers.length > 1) {
      onChange(replaceLayers(doc, surface.id, turnLayers(p.layers, k, Math.abs(da) < 4 ? 0 : da, fitTextBox)), `pinch:${p.layers.map((x) => x.id).join()}`);
      return;
    }
    if (cropMode && l.kind === "image") {
      const zoomV: number = Math.max(1, Math.min(10, l.crop.zoom * k));
      onChange(updateLayer(doc, l.id, { crop: { ...l.crop, zoom: zoomV } }), `pinch:${l.id}`);
      return;
    }
    const cx: number = l.x + l.w / 2;
    const cy: number = l.y + l.h / 2;
    let rotation: number = l.rotation + da;
    for (const snapA of [0, 90, 180, 270, -90, -180, 360]) if (Math.abs(rotation - snapA) < 4) rotation = snapA;
    if (l.kind === "text") {
      const next = fitTextBox({ ...l, rotation, sizePt: Math.max(2, Math.min(600, l.sizePt * k)) });
      onChange(updateLayer(doc, l.id, { ...next, x: cx - next.w / 2, y: cy - next.h / 2 }), `pinch:${l.id}`);
    } else {
      const w: number = Math.max(1, l.w * k);
      const h: number = Math.max(1, l.h * k);
      onChange(updateLayer(doc, l.id, { x: cx - w / 2, y: cy - h / 2, w, h, rotation }), `pinch:${l.id}`);
    }
  };
  const onTouchEnd = (e: Konva.KonvaEventObject<TouchEvent>) => {
    if (e.evt.touches.length < 2) pinch.current = null;
  };

  // ─── Files dropped on the canvas ───────────────────────────────────────
  const stageRef = useRef<Konva.Stage>(null);
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file || !props.onDropFile) return;
    const stage = stageRef.current;
    let target: string | null = null;
    if (stage) {
      stage.setPointersPositions(e.nativeEvent);
      const pos = stage.getPointerPosition();
      const hit = pos ? stage.getIntersection(pos) : null;
      if (hit && hit.id() && surface.layers.some((l) => l.id === hit.id() && l.kind === "image")) target = hit.id();
    }
    props.onDropFile(file, target);
  };

  // ─── Guides drawn over the design (never exported) ─────────────────────
  const px = (n: number) => n / scale;
  const hatch = useMemo(
    () =>
      function hatchScene(ctx: Konva.Context, shape: Konva.Shape) {
        const c = nativeOf(ctx);
        const w: number = shape.width();
        const h: number = shape.height();
        c.save();
        c.beginPath();
        c.rect(0, 0, w, h);
        c.clip();
        c.fillStyle = "rgba(20,33,61,0.08)";
        c.fillRect(0, 0, w, h);
        c.strokeStyle = "rgba(20,33,61,0.28)";
        c.lineWidth = shape.getAttr("lw") as number;
        const step: number = shape.getAttr("step") as number;
        c.beginPath();
        for (let d = -h; d < w + h; d += step) {
          c.moveTo(d, 0);
          c.lineTo(d + h, h);
        }
        c.stroke();
        c.restore();
      },
    [],
  );

  const placeholderLabel: string = labels.photoPlaceholder;
  const anchor: number = touch ? 18 : 10;
  // A thin layer (text on a pen): handles outside its box instead of over the letters.
  const selPad: number = selected ? selectionPadding(selected.h * scale, anchor) : 0;

  return (
    <div
      ref={boxRef}
      className="relative h-full w-full touch-none overflow-hidden select-none"
      onTouchStartCapture={hold}
      onMouseDownCapture={(e) => {
        if (e.button === 0) hold();
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
      data-studio-canvas
    >
      {size.w > 0 ? (
        <Stage
          ref={stageRef}
          width={size.w}
          height={size.h}
          onMouseDown={onStageDown}
          onTouchStart={(e) => {
            onTouchStart(e);
            if (e.evt.touches.length === 1) onStageDown(e);
          }}
          onMouseMove={onStageMove}
          onTouchMove={(e) => {
            onTouchMove(e);
            if (e.evt.touches.length === 1) onStageMove(e);
          }}
          onMouseUp={onStageUp}
          onTouchEnd={(e) => {
            onTouchEnd(e);
            onStageUp();
          }}
          onWheel={onWheel}
        >
          {/* Product under the design + the design's background. */}
          <Layer listening={true}>
            <Rect name="bg" x={0} y={0} width={size.w} height={size.h} fill="rgba(0,0,0,0)" />
            <Group x={ox} y={oy} scaleX={scale} scaleY={scale} listening={false}>
              {backdrop ? (
                backdrop.image ? <KonvaImage image={backdrop.image} x={backdrop.x} y={backdrop.y} width={backdrop.w} height={backdrop.h} /> : null
              ) : (
                <Rect
                  x={0}
                  y={0}
                  width={W}
                  height={H}
                  fill={productColor ?? "#ffffff"}
                  shadowColor="rgba(20,33,61,0.18)"
                  shadowBlur={24}
                  shadowOffsetY={8}
                />
              )}
              {surface.background ? <Rect x={0} y={0} width={W} height={H} fill={surface.background} /> : null}
            </Group>
          </Layer>

          {/* Layers, clipped to the print area. On a coloured sublimation mug they lie over its colour: white is not printed. */}
          <Layer
            ref={(n) => {
              const c: HTMLCanvasElement | undefined = n?.getCanvas()._canvas;
              if (c) c.style.mixBlendMode = spec.whiteAs ? "multiply" : "";
            }}
          >
            <Group x={ox} y={oy} scaleX={scale} scaleY={scale} clipX={0} clipY={0} clipWidth={W} clipHeight={H}>
              {surface.layers.map((l) =>
                l.hidden ? null : (
                  <Shape
                    key={l.id}
                    id={l.id}
                    ref={(n) => {
                      if (n) nodes.current.set(l.id, n);
                      else nodes.current.delete(l.id);
                    }}
                    x={l.x + l.w / 2}
                    y={l.y + l.h / 2}
                    offsetX={l.w / 2}
                    offsetY={l.h / 2}
                    width={l.w}
                    height={l.h}
                    rotation={l.rotation}
                    // A locked drawing is the ground of the design: a tap goes to what lies on or under it (the layer list still has it).
                    listening={!(l.kind === "shape" && l.shape === "art" && l.locked)}
                    draggable={!l.locked && !(fixed && selectedIds.includes(l.id)) && !(cropMode && l.id === selectedId)}
                    data-redraw={redrawKey}
                    sceneFunc={(ctx, shape) => {
                      const c = nativeOf(ctx);
                      const abs = shape.getAbsoluteScale();
                      c.save();
                      // Walk-in: an untouched sample (and the band of no caption) is a hint here, it is not printed.
                      if (unprinted.has(l.id)) c.globalAlpha *= selectedIds.includes(l.id) || overPhoto(l) ? 0.8 : 0.35;
                      if (Math.abs(abs.x - abs.y) < 1e-3 && abs.x > 0) {
                        c.scale(1 / abs.x, 1 / abs.y);
                        drawLayerLocal(c, l, assets, { pxPerMm: abs.x, placeholders: true, placeholderLabel, whiteInk: spec.whiteInk });
                      } else {
                        drawLayerLocal(c, l, assets, { pxPerMm: 1, placeholders: true, placeholderLabel, whiteInk: spec.whiteInk });
                      }
                      c.restore();
                    }}
                    hitFunc={(ctx, shape) => {
                      // A large drawing (a frame, a wreath) is caught by its lines: what stands inside it stays within reach.
                      if (l.kind === "art" && l.w * l.h > W * H * 0.2) {
                        drawArtHit(nativeOf(ctx), l, shape.colorKey, Math.max(1, 10 / scale));
                        return;
                      }
                      ctx.beginPath();
                      ctx.rect(0, 0, l.w, l.h);
                      ctx.closePath();
                      ctx.fillStrokeShape(shape);
                    }}
                    onMouseDown={(e) => press(l, adding || holdsKey(e.evt))}
                    onTouchStart={() => press(l, adding)}
                    onClick={() => release(l)}
                    onTap={() => release(l)}
                    onDblClick={(e) => !adding && !holdsKey(e.evt) && openLayer(l)}
                    onDblTap={() => !adding && openLayer(l)}
                    onDragStart={() => {
                      setBusy(true);
                      if (!selectedIds.includes(l.id)) onSelect(groupIds(surface.layers, l.id));
                    }}
                    onDragMove={(e) => onDragMove(l, e)}
                    onDragEnd={(e) => onDragEnd(l, e)}
                  />
                ),
              )}
            </Group>
            {backdrop?.overlay && selectedIds.length === 0 ? (
              <Group x={ox} y={oy} scaleX={scale} scaleY={scale} listening={false}>
                <KonvaImage image={backdrop.overlay} x={backdrop.x} y={backdrop.y} width={backdrop.w} height={backdrop.h} listening={false} />
              </Group>
            ) : null}
            <Transformer
              ref={trRef}
              rotateEnabled
              rotationSnaps={[0, 45, 90, 135, 180, 225, 270, 315]}
              rotationSnapTolerance={4}
              onTransformStart={() => setBusy(true)}
              onTransformEnd={onTransformEnd}
              keepRatio={selected?.kind !== "shape"}
              enabledAnchors={
                several || selected?.kind === "text" || selected?.kind === "qr" || selected?.kind === "art"
                  ? ["top-left", "top-right", "bottom-left", "bottom-right"]
                  : ["top-left", "top-center", "top-right", "middle-left", "middle-right", "bottom-left", "bottom-center", "bottom-right"]
              }
              anchorSize={anchor}
              padding={selPad}
              anchorCornerRadius={3}
              anchorStroke={BLUE}
              anchorStrokeWidth={1.5}
              borderStroke={BLUE}
              borderStrokeWidth={1.5}
              rotateAnchorOffset={touch ? 34 : 26}
              ignoreStroke
              flipEnabled={false}
              boundBoxFunc={(oldBox, newBox) => (Math.abs(newBox.width) < 8 || Math.abs(newBox.height) < 8 ? oldBox : newBox)}
            />
          </Layer>

          {/* Guides: print area, trim margin, safe zone, mug handle + seam, snapping lines. */}
          <Layer listening={false}>
            <Group x={ox} y={oy} scaleX={scale} scaleY={scale}>
              {heart ? (
                // The heart puzzle: everything outside the heart is cut off with the cardboard (the file stays a rectangle).
                <Shape
                  sceneFunc={(c, shape) => {
                    const b: number = Math.max(0, surface.bleedMm);
                    c.beginPath();
                    // The file edge the other way round from the heart: the heart is left out of the fill.
                    c.moveTo(0, 0);
                    c.lineTo(0, H);
                    c.lineTo(W, H);
                    c.lineTo(W, 0);
                    c.closePath();
                    traceHeart(c, b, b, W - b * 2, H - b * 2);
                    c.fillShape(shape);
                  }}
                  fill="rgba(255,255,255,0.62)"
                />
              ) : (spec.trimmed || spec.bleedShade) && surface.bleedMm > 0 ? (
                // Business cards: the band outside the cut line is shaded — it is printed, then cut off (a puzzle: runs past its edge).
                <Shape
                  sceneFunc={(c, shape) => {
                    const b: number = surface.bleedMm;
                    c.beginPath();
                    c.rect(0, 0, W, H);
                    c.rect(b, H - b, W - b * 2, -(H - b * 2));
                    c.closePath();
                    c.fillShape(shape);
                  }}
                  fill="rgba(255,255,255,0.45)"
                />
              ) : null}
              {spec.zones.map((z, i) => (
                <Group key={`z${i}`}>
                  <Shape x={z.x} y={0} width={z.w} height={H} sceneFunc={hatch} lw={px(1)} step={px(8)} />
                  <Text
                    text={labels.handle}
                    x={z.x + z.w / 2 - px(6)}
                    y={H}
                    rotation={-90}
                    width={H}
                    align="center"
                    fontSize={px(11)}
                    fontStyle="800"
                    fill="#14213d"
                  />
                </Group>
              ))}
              {spec.seams.map((s, i) => (
                <Line key={`s${i}`} points={[s, -px(10), s, H + px(10)]} stroke="#14213d" strokeWidth={px(2)} dash={[px(2), px(3)]} />
              ))}
              {spec.seams.length ? (
                <Text text={labels.seam} x={0} y={H + px(12)} fontSize={px(11)} fontStyle="700" fill="#14213d" />
              ) : null}
              {labels.zones
                ? mugViewZones(spec).map((z, i) => {
                    // Faint, outside the print: ticks between the zones and the names under them (never printed).
                    const seamW: number = spec.seams.length ? px(11) * 0.62 * labels.seam.length + px(8) : 0;
                    const textW: number = px(10) * 0.62 * labels.zones![i]!.length;
                    const x0: number = i === 0 ? Math.max(z.x + z.w / 2 - textW / 2, seamW) : z.x + z.w / 2 - textW / 2;
                    return (
                      <Group key={`vz${i}`}>
                        {i > 0 ? <Line points={[z.x, H + px(2), z.x, H + px(9)]} stroke="rgba(20,33,61,0.35)" strokeWidth={px(1)} /> : null}
                        <Text text={labels.zones![i]!} x={x0} y={H + px(12)} fontSize={px(10)} fontStyle="600" fill="rgba(20,33,61,0.5)" />
                      </Group>
                    );
                  })
                : null}
              <Rect x={0} y={0} width={W} height={H} stroke="rgba(20,33,61,0.35)" strokeWidth={px(1)} />
              {labels.lid ? (
                // Thermos: which end of the strip is the lid — left along it, top when the design stands.
                H > W ? (
                  <Group>
                    <Rect x={-px(6)} y={-px(12)} width={W + px(12)} height={px(5)} fill="#131315" cornerRadius={px(2)} />
                    {/* Above the strip; with the top out of the view, at the top of what is seen. */}
                    <Text text={labels.lid} x={W / 2 - px(60)} y={Math.max(-px(28), (6 - oy) / scale)} width={px(120)} align="center" fontSize={px(11)} fontStyle="800" fill={oy < 0 ? readableInk(surface.background ?? productColor ?? "#ffffff") : "#14213d"} opacity={oy < 0 ? 0.75 : 1} />
                  </Group>
                ) : (
                  <Group>
                    <Rect x={-px(7)} y={-px(4)} width={px(4)} height={H + px(8)} fill="#131315" cornerRadius={px(2)} />
                    {/* Drawn, not typed: iOS has no «◀» and shows a boxed question mark. */}
                    <Line points={[-px(7), H + px(13.5), 0, H + px(9.5), 0, H + px(17.5)]} closed fill="#14213d" />
                    <Text text={labels.lid} x={px(4)} y={H + px(8)} fontSize={px(11)} fontStyle="800" fill="#14213d" />
                  </Group>
                )
              ) : null}
              {heart ? (
                // The cut line is the heart; it is the edge whatever the bleed.
                <Shape
                  sceneFunc={(c, shape) => {
                    const b: number = Math.max(0, surface.bleedMm);
                    c.beginPath();
                    traceHeart(c, b, b, W - b * 2, H - b * 2);
                    c.strokeShape(shape);
                  }}
                  stroke={RED}
                  strokeWidth={px(1.4)}
                  dash={[px(5), px(4)]}
                />
              ) : null}
              {surface.bleedMm > 0 ? (
                <>
                  {heart ? null : (
                    <Rect
                      x={surface.bleedMm}
                      y={surface.bleedMm}
                      width={W - surface.bleedMm * 2}
                      height={H - surface.bleedMm * 2}
                      stroke={RED}
                      strokeWidth={px(1.2)}
                      dash={[px(5), px(4)]}
                    />
                  )}
                  {labels.lid && H > W ? (
                    // Beside the upright strip: above it is the lid.
                    <Text visible={ox > 100} text={labels.bleed} x={-px(98)} y={Math.max(0, (34 - oy) / scale)} width={px(88)} align="right" fontSize={px(11)} fontStyle="600" fill="rgba(20,33,61,0.6)" />
                  ) : (
                    <Text text={labels.bleed} x={0} y={-px(17)} fontSize={px(11)} fontStyle="600" fill="rgba(20,33,61,0.6)" />
                  )}
                  {labels.cutLine ? (
                    <Text text={labels.cutLine} x={W - px(160)} width={px(160)} align="right" y={-px(17)} fontSize={px(11)} fontStyle="700" fill="#a82e22" />
                  ) : null}
                </>
              ) : null}
              {heart ? (
                // Faces and letters: inside a smaller heart, the safe band in from the cut all round.
                <Shape
                  sceneFunc={(c, shape) => {
                    const m: number = Math.max(0, surface.safeMm);
                    c.beginPath();
                    traceHeart(c, m, m, W - m * 2, H - m * 2);
                    c.strokeShape(shape);
                  }}
                  stroke={BLUE}
                  strokeWidth={px(1.2)}
                  dash={[px(6), px(4)]}
                />
              ) : (
                <Rect
                  x={surface.safeMm}
                  y={surface.safeMm}
                  width={W - surface.safeMm * 2}
                  height={H - surface.safeMm * 2}
                  stroke={BLUE}
                  strokeWidth={px(1.2)}
                  dash={[px(6), px(4)]}
                />
              )}
              {labels.lid || heart ? null : <Text
                text={labels.safeZone}
                x={surface.safeMm + px(4)}
                // A low strip (pen): the label under the area (and its left / centre / right names) instead of over the design.
                y={(H - surface.safeMm * 2) * scale < 48 ? H + px(labels.zones ? 26 : 4) : H - surface.safeMm - px(16)}
                fontSize={px(11)}
                fontStyle="700"
                fill="#1d4fbf"
              />}
              {several && !busy
                ? pickedLayers.map((l) =>
                    l.hidden ? null : <Rect key={`o${l.id}`} x={l.x + l.w / 2} y={l.y + l.h / 2} offsetX={l.w / 2} offsetY={l.h / 2} width={l.w} height={l.h} rotation={l.rotation} stroke={BLUE} strokeWidth={px(1)} dash={fixed ? [px(3), px(3)] : undefined} />,
                  )
                : null}
              {marqueeBox ? <Rect x={marqueeBox.x} y={marqueeBox.y} width={marqueeBox.w} height={marqueeBox.h} fill="rgba(47,111,237,0.1)" stroke={BLUE} strokeWidth={px(1)} /> : null}
              {guides.x.map((g, i) => (
                <Line key={`gx${i}`} points={[g.at, -px(14), g.at, H + px(14)]} stroke={MAGENTA} strokeWidth={px(1.5)} dash={g.kind === "center" ? undefined : [px(4), px(3)]} />
              ))}
              {guides.y.map((g, i) => (
                <Line key={`gy${i}`} points={[-px(14), g.at, W + px(14), g.at]} stroke={MAGENTA} strokeWidth={px(1.5)} dash={g.kind === "center" ? undefined : [px(4), px(3)]} />
              ))}
              {guides.x.some((g) => g.kind === "center") ? (
                <Group x={W / 2 + px(5)} y={-px(14)}>
                  <Rect width={px(44)} height={px(16)} fill={MAGENTA} cornerRadius={px(3)} />
                  <Text text={labels.center} width={px(44)} height={px(16)} align="center" verticalAlign="middle" fontSize={px(10)} fontStyle="800" fill="#ffffff" />
                </Group>
              ) : null}
            </Group>
          </Layer>
        </Stage>
      ) : null}
    </div>
  );
}

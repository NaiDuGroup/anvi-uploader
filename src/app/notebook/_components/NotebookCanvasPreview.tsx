"use client";

import {
  useRef,
  useEffect,
  useState,
  useCallback,
  forwardRef,
  useImperativeHandle,
} from "react";
import type { NotebookTemplate, PhotoSettings } from "@/lib/notebook/templates";
import { renderNotebookLayout } from "@/lib/notebook/canvasRenderer";
import { useCanvasFonts } from "@/lib/editor/useEditorFonts";

export interface NotebookCanvasPreviewHandle {
  getCanvas(): HTMLCanvasElement | null;
  /** Wait for the layout's font (with a timeout) and redraw: call before exporting. */
  prepareForExport(): Promise<void>;
}

interface NotebookCanvasPreviewProps {
  template: NotebookTemplate;
  photoUrls: string[];
  photoSettings?: PhotoSettings[];
  text: string;
  fontFamily: string;
  textColor: string;
  backgroundColor: string;
  onCanvasReady?: (canvas: HTMLCanvasElement) => void;
  /**
   * Optional className applied to the canvas itself. Use this to add a
   * `max-h-[...]` cap on the rendered preview. Without a cap, A5 notebooks
   * (portrait) blow up to ~140% of the viewport height when the preview
   * sits in a wide editor column, forcing the user to scroll. Combined
   * with `aspect-ratio` + `width: auto`, the browser shrinks both axes
   * proportionally to honour the height cap.
   */
  canvasClassName?: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export const NotebookCanvasPreview = forwardRef<
  NotebookCanvasPreviewHandle,
  NotebookCanvasPreviewProps
>(function NotebookCanvasPreview(
  {
    template,
    photoUrls,
    photoSettings,
    text,
    fontFamily,
    textColor,
    backgroundColor,
    onCanvasReady,
    canvasClassName,
  },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [images, setImages] = useState<HTMLImageElement[]>([]);

  useEffect(() => {
    if (canvasRef.current && onCanvasReady) {
      onCanvasReady(canvasRef.current);
    }
  }, [onCanvasReady]);

  // Latest loaded photos, read by `render` so an export right after the
  // photos finish loading never draws the previous (e.g. empty) set.
  const imagesRef = useRef<HTMLImageElement[]>([]);
  const photosLoaded = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    photosLoaded.current = Promise.all(photoUrls.map(loadImage))
      .then((loaded) => {
        if (cancelled) return;
        imagesRef.current = loaded;
        setImages(loaded);
      })
      .catch(() => {
        if (cancelled) return;
        imagesRef.current = [];
        setImages([]);
      });
    return () => {
      cancelled = true;
    };
  }, [photoUrls]);

  const { resolvedFont, fontsTick, prepare } = useCanvasFonts(fontFamily, text);

  const render = useCallback(() => {
    if (!canvasRef.current) return;
    renderNotebookLayout(canvasRef.current, {
      template,
      // `images` (state) only triggers the redraw; the ref is always current.
      photos: imagesRef.current,
      photoSettings,
      text,
      fontFamily: resolvedFont,
      textColor,
      backgroundColor,
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `images` / `fontsTick` only trigger a redraw
  }, [
    template,
    images,
    photoSettings,
    text,
    resolvedFont,
    textColor,
    backgroundColor,
    fontsTick,
  ]);

  const renderRef = useRef(render);
  useEffect(() => {
    renderRef.current = render;
    render();
  }, [render]);

  useImperativeHandle(ref, () => ({
    getCanvas: () => canvasRef.current,
    // Export draws the latest state with its font loaded (never the fallback).
    prepareForExport: async () => {
      // An empty slot is now left blank, so a photo still loading would
      // silently go missing from the print file: wait for it.
      await photosLoaded.current;
      await prepare();
      renderRef.current();
    },
  }), [prepare]);

  // The template carries its instantiated canvas size; CSS aspect ratio
  // must follow it so non-A5 hardcovers don't get squished.
  const aspectRatio = `${template.canvasWidth} / ${template.canvasHeight}`;

  // When a max-height cap is passed via `canvasClassName`, switch the canvas
  // from "fill width" to "fit either axis": set `width: auto` so the canvas
  // can shrink horizontally as the `max-height` kicks in, and let
  // `aspect-ratio` keep both axes in sync. Without a cap, fall back to the
  // legacy "fill parent width" layout used by all small thumbnails.
  const capped = Boolean(canvasClassName);

  return (
    <div
      className={`rounded-xl border border-gray-200 overflow-hidden bg-gray-50 ${
        capped ? "flex items-center justify-center" : ""
      }`}
    >
      <canvas
        ref={canvasRef}
        className={capped ? `block mx-auto ${canvasClassName}` : "w-full"}
        style={
          capped
            ? { aspectRatio, width: "auto", maxWidth: "100%" }
            : { aspectRatio, display: "block" }
        }
      />
    </div>
  );
});

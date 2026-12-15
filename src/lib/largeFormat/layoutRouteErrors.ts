/**
 * Errors of the roll layout / cut-frame PDF routes that the workshop can act
 * on: answered as 422 JSON `{ error: <code>, message: <Russian text> }` (the
 * board modals show `message`) instead of an empty / English 500.
 */
import { CutArtworkUnsupportedError } from "@/lib/cutContour/artwork";
import { LF_CUT_MAX_FRAMES } from "./lfCutFrames";

/** An order file could not be read from storage (missing / empty / unreadable). */
export class LayoutFileLoadError extends Error {
  readonly code = "file_load_failed" as const;
  constructor(
    readonly fileName: string,
    readonly orderNumber: number | null,
  ) {
    super(`Could not load file: ${fileName}`);
    this.name = "LayoutFileLoadError";
  }
}

export function layoutFileLoadMessageRu(fileName: string, orderNumber: number | null): string {
  const order = orderNumber != null ? ` заказа №${orderNumber}` : "";
  return `Не удалось загрузить файл «${fileName}»${order} — снимите галочку с этой позиции или перезагрузите файл`;
}

export const CUT_FRAMES_TOO_MANY_MESSAGE_RU = `Слишком много рамок резки (больше ${LF_CUT_MAX_FRAMES}) — выберите меньше позиций за раз`;

export interface LayoutRouteErrorBody {
  error: string;
  message: string;
  fileName?: string;
  orderNumber?: number;
}

/** The 4xx answer of a known error; null for anything else (a real 500). */
export function layoutRouteErrorBody(error: unknown): { status: number; body: LayoutRouteErrorBody } | null {
  if (error instanceof LayoutFileLoadError) {
    return {
      status: 422,
      body: {
        error: error.code,
        message: layoutFileLoadMessageRu(error.fileName, error.orderNumber),
        fileName: error.fileName,
        ...(error.orderNumber != null ? { orderNumber: error.orderNumber } : {}),
      },
    };
  }
  if (error instanceof CutArtworkUnsupportedError) {
    return { status: 422, body: { error: "file_unsupported", message: error.message, fileName: error.fileName } };
  }
  if (error instanceof Error && error.message === "cut_frames_too_many") {
    return { status: 422, body: { error: "cut_frames_too_many", message: CUT_FRAMES_TOO_MANY_MESSAGE_RU } };
  }
  return null;
}

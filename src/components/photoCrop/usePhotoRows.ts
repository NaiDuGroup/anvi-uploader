"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { makeExactPhoto, makeReadyPhoto, readPhoto } from "@/lib/photoCrop/browser";
import { decisionKey, exactKey, withAsIs, type PhotoDecision } from "@/lib/photoCrop/decision";
import type { PhotoPx } from "@/lib/photoCrop/geometry";
import { fileReader, hasMoreFrames, isCmykJpeg } from "@/lib/photoCrop/multiFrame";
import { paperNamePart, paperOfType } from "@/lib/photoCrop/paper";
import { hasBleed, ownFileName, photoPlan, type PhotoPlan, type PhotoSize, type PhotoSizeMm } from "@/lib/photoCrop/staffPhotos";
import { readLocalFileMetaCached } from "@/lib/files/useLocalFileMeta";
import type { ArtworkSizeIssue } from "@/lib/files/artworkSizeCheck";
import type { CropPhoto } from "./PhotoCropPanel";

/** A picked picture and the sheet it is ordered on. */
export interface PhotoRow {
  id: string;
  file: File;
  paperType: string;
  gray?: boolean;
}

interface PhotoRead {
  /** Null: the browser cannot open it. */
  px: PhotoPx | null;
  mm: PhotoSizeMm | null;
  cmyk?: boolean;
  /** Read only for a picture that is asked about. */
  preview?: string;
}

/** Larger pictures (banners picked before their row gets its type) are opened only when the crop step is on screen. */
const EARLY_MAX_PIXELS = 60_000_000;

/** The ready file of a row could not be made. */
export class PhotoPrepareError extends Error {
  constructor(
    readonly rowId: string,
    readonly fileName: string,
  ) {
    super("photo_prepare_failed");
  }
}

const sizeOf = (read: PhotoRead | undefined): PhotoSize | null => (read?.px ? { px: read.px, mm: read.mm, cmyk: read.cmyk } : null);

/** Header facts first: only a picture nobody can measure that way is opened for them. */
async function readFacts(file: File): Promise<PhotoRead> {
  const none: PhotoRead = { px: null, mm: null };
  try {
    const read = fileReader(file);
    if (await hasMoreFrames(read)) return none;
    const cmyk: boolean = await isCmykJpeg(read);
    const meta = await readLocalFileMetaCached(file);
    if (meta.pixelWidth && meta.pixelHeight) {
      const mm = meta.widthMm && meta.heightMm && !meta.dpiXY ? { widthMm: meta.widthMm, heightMm: meta.heightMm } : null;
      return { px: { width: meta.pixelWidth, height: meta.pixelHeight }, mm, cmyk };
    }
  } catch {
    // Opened below.
  }
  const opened = await readPhoto(file);
  return opened ? { px: opened.px, mm: null, preview: opened.preview } : none;
}

/** The size at its own dpi, turned as the picture is seen (a PNG's turn is not in its header facts). */
function turnedLike({ px, mm }: PhotoRead, seen: PhotoPx): PhotoSizeMm | null {
  const turned: boolean = !!px && px.width !== seen.width && px.width === seen.height;
  return mm && turned ? { widthMm: mm.heightMm, heightMm: mm.widthMm } : mm;
}

/** What the rows say under a file, and the usual size warnings that do not hold for it. */
export interface PhotoRowState {
  kind: "next" | "framed" | "matches" | "asIs";
  mute: readonly ArtworkSizeIssue[];
}

const MUTE_ALL: readonly ArtworkSizeIssue[] = ["larger", "aspect", "nodpi"];

/**
 * The crop step of the order wizard and of «replace file»: reads the picked
 * pictures, holds what was chosen for them and makes the file that is sent.
 * Everything is worked out from the picked file, for the paper the row has now.
 */
export function usePhotoRows(rows: readonly PhotoRow[], stepOpen: boolean, framing: string | null = null) {
  const [reads, setReads] = useState<ReadonlyMap<File, PhotoRead>>(() => new Map());
  const [choices, setChoices] = useState<ReadonlyMap<string, { file: File; decision: PhotoDecision }>>(() => new Map());

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const measuring = useRef(new WeakSet<File>());
  useEffect(() => {
    for (const { file } of rows) {
      if (measuring.current.has(file)) continue;
      measuring.current.add(file);
      void readFacts(file).then((read) => mounted.current && setReads((prev) => new Map(prev).set(file, read)));
    }
  }, [rows]);

  const plans = useMemo((): { row: PhotoRow; read: PhotoRead | undefined; plan: PhotoPlan }[] => {
    return rows.map((row) => {
      const read = reads.get(row.file);
      const chosen = choices.get(row.id);
      return { row, read, plan: photoPlan(sizeOf(read), row.paperType, chosen?.file === row.file ? chosen.decision : null) };
    });
  }, [rows, reads, choices]);

  const opening = useRef(new WeakSet<File>());
  useEffect(() => {
    // What is asked about first; the others only once somebody may look at them.
    const asked = plans.filter(({ plan }) => plan.kind === "choice" && !plan.aside);
    const aside = plans.filter(({ row, plan }) => plan.kind === "choice" && plan.aside && (stepOpen || row.id === framing));
    for (const { row, read, plan } of [...asked, ...aside]) {
      if (plan.kind !== "choice" || !read?.px || read.preview || opening.current.has(row.file)) continue;
      if (!stepOpen && row.id !== framing && read.px.width * read.px.height > EARLY_MAX_PIXELS) continue;
      opening.current.add(row.file);
      void readPhoto(row.file).then((opened) => {
        if (!mounted.current) return;
        setReads((prev) => new Map(prev).set(row.file, opened ? { ...read, px: opened.px, mm: turnedLike(read, opened.px), preview: opened.preview } : { px: null, mm: null }));
      });
    }
  }, [plans, stepOpen, framing]);

  /** Pictures of the crop step. */
  const photos = useMemo(
    (): CropPhoto[] =>
      plans.flatMap(({ row, read, plan }) => {
        const paper = paperOfType(row.paperType);
        if (plan.kind !== "choice" || !read?.px || !paper) return [];
        return [
          {
            id: row.id,
            name: row.file.name,
            file: row.file,
            px: read.px,
            preview: read.preview ?? "",
            paper,
            sizeText: paperNamePart(row.paperType).replace("x", "×"),
            gray: row.gray,
            decision: plan.decision,
            aside: plan.aside,
            cmyk: read.cmyk,
          },
        ];
      }),
    [plans],
  );

  /** Files that could not be prepared for this paper and go as they were picked: read at once by the sending code. */
  const forced = useRef(new Map<string, { file: File; paperType: string }>());
  const decide = useCallback(
    (changes: ReadonlyMap<string, PhotoDecision>): void => {
      const files = new Map(rows.map((r) => [r.id, r.file]));
      for (const id of changes.keys()) forced.current.delete(id);
      setChoices((prev) => {
        const next = new Map([...prev].filter(([id, c]) => files.get(id) === c.file));
        for (const [id, decision] of changes) if (files.has(id)) next.set(id, { file: files.get(id)!, decision });
        return next;
      });
    },
    [rows],
  );

  const latest = useRef(plans);
  useLayoutEffect(() => {
    latest.current = plans;
  }, [plans]);

  const planOf = useCallback((id: string) => {
    const p = latest.current.find((x) => x.row.id === id);
    const f = forced.current.get(id);
    return p && !(f?.file === p.row.file && f.paperType === p.row.paperType) ? p : null;
  }, []);

  /** What becomes of the row's file; «» when it goes as it was picked (for the id of the order's content). */
  const keyOf = useCallback(
    (id: string): string => {
      const p = planOf(id);
      return p?.plan.kind === "choice" ? decisionKey(p.plan.decision) : p?.plan.kind === "exact" ? exactKey(p.row.paperType) : "";
    },
    [planOf],
  );

  /** The file to send for a row; null: the picked one. */
  const readyFile = useCallback(
    async (id: string): Promise<File | null> => {
      const p = planOf(id);
      if (!p || p.plan.kind === "as_picked") return null;
      const { file, paperType } = p.row;
      if (p.plan.kind === "choice" && p.plan.decision.asIs) return null;
      try {
        const made = p.plan.kind === "exact" ? await makeExactPhoto(file, paperType, p.plan.keepPixels) : await makeReadyPhoto(file, paperType, p.plan.decision.choice);
        return made && new File([made.file], ownFileName(file.name, made.file.type), { type: made.file.type });
      } catch {
        throw new PhotoPrepareError(id, file.name);
      }
    },
    [planOf],
  );

  /** After a failure: this picture is sent as it was picked. */
  const sendAsPicked = useCallback((id: string): void => {
    const p = latest.current.find((x) => x.row.id === id);
    if (!p) return;
    if (p.plan.kind === "choice") decide(new Map([[id, { ...withAsIs(p.plan.decision), confirmed: true }]]));
    forced.current.set(id, { file: p.row.file, paperType: p.row.paperType });
  }, [decide]);

  /** A frame chosen from the rows: accepted as it is made. Left as it was, the row stays aside. */
  const frame = (id: string, decision: PhotoDecision): void => {
    const p = plans.find((x) => x.row.id === id);
    if (!p) return;
    const start = photoPlan(sizeOf(p.read), p.row.paperType);
    if (decision.asIs && start.kind === "choice" && start.aside) {
      forced.current.delete(id);
      setChoices((prev) => new Map([...prev].filter(([x]) => x !== id)));
    } else decide(new Map([[id, { ...decision, confirmed: true }]]));
  };

  const states = useMemo((): ReadonlyMap<string, PhotoRowState> => {
    const out = new Map<string, PhotoRowState>();
    for (const { row, read, plan } of plans) {
      const paper = paperOfType(row.paperType);
      const size = sizeOf(read);
      if (!paper || !size || plan.kind === "as_picked") continue;
      // Only the density of such a file may change: the usual checks stay true.
      if (plan.kind === "exact") {
        if (!plan.keepPixels) out.set(row.id, { kind: "matches", mute: MUTE_ALL });
      } else if (plan.decision.asIs) out.set(row.id, { kind: "asIs", mute: hasBleed(size, paper) ? MUTE_ALL : ["aspect", "nodpi"] });
      else out.set(row.id, { kind: plan.decision.confirmed ? "framed" : "next", mute: MUTE_ALL });
    }
    return out;
  }, [plans]);

  return {
    photos,
    states,
    frame,
    /** The step has something to show: not only pictures left as they are. */
    hasStep: photos.some((p) => !p.aside),
    /** Previews of what would be cut are not there yet: nothing to accept. */
    waiting: photos.some((p) => !p.preview && !p.decision.asIs),
    /** Something is asked and not confirmed yet. */
    toConfirm: photos.some((p) => !p.decision.confirmed),
    /** Sizes still being read: too early to say whether anything has to be chosen. */
    measuring: plans.some((p) => !p.read),
    /** Pictures the browser cannot open: they go as they are. */
    unopened: new Set(plans.filter((p) => p.read?.px === null).map((p) => p.row.id)) as ReadonlySet<string>,
    decide,
    confirmAll: () => decide(new Map(photos.filter((p) => !p.decision.confirmed).map((p) => [p.id, { ...p.decision, confirmed: true }]))),
    keyOf,
    readyFile,
    sendAsPicked,
  };
}

export type PhotoRows = ReturnType<typeof usePhotoRows>;

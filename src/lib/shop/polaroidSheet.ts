import sharp from "sharp";
import { photoCard, shopPhotoSize, type PolaroidLook } from "@/lib/storefront/printPrices";

/**
 * Polaroids for the photo lab, two on a 15×10 sheet (Elvira, 2026-12-28). A
 * portrait card stands as it is; a landscape one is turned with its top to the
 * outer edge, so the wide margins meet in the middle. Server only.
 */

const DPI = 300;
const px = (cm: number): number => Math.round((cm / 2.54) * DPI);
/** One half of the sheet = a portrait card. */
export const POLAROID_HALF_PX = { width: px(7.5), height: px(10) } as const;
const WHITE = "#ffffff";

/** One card, upright as it is looked at. */
export interface PolaroidCardImage {
  png: Buffer;
  landscape: boolean;
}

/** The card with its white frame. Throws when the picture cannot be read. */
export async function renderPolaroidCard(photo: Buffer, look: PolaroidLook): Promise<PolaroidCardImage> {
  const meta = await sharp(photo, { failOn: "none" }).metadata();
  const turned: boolean = (meta.orientation ?? 1) >= 5;
  const seen = { width: turned ? meta.height : meta.width, height: turned ? meta.width : meta.height };
  const { card, window: win, margin } = photoCard(shopPhotoSize("polaroid")!, seen, look.card)!;
  const landscape: boolean = card.widthCm > card.heightCm;
  const picture = await sharp(photo, { failOn: "none" })
    .rotate()
    .resize({ width: px(win.widthCm), height: px(win.heightCm), fit: look.whole ? "contain" : "cover", background: WHITE })
    .flatten({ background: WHITE })
    .toColourspace("srgb")
    .png()
    .toBuffer();
  const half = POLAROID_HALF_PX;
  const png = await sharp({
    create: { width: landscape ? half.height : half.width, height: landscape ? half.width : half.height, channels: 3, background: WHITE },
  })
    .composite([{ input: picture, left: px(margin.left), top: px(margin.top) }])
    .png()
    .toBuffer();
  return { png, landscape };
}

/** The 15×10 sheet (JPEG, 300 dpi); without a second card its right half stays white. */
export async function renderPolaroidSheet(left: PolaroidCardImage, right: PolaroidCardImage | null): Promise<Buffer> {
  const half = POLAROID_HALF_PX;
  const placed = (c: PolaroidCardImage, angle: number): Promise<Buffer> | Buffer => (c.landscape ? sharp(c.png).rotate(angle).png().toBuffer() : c.png);
  return sharp({ create: { width: half.width * 2, height: half.height, channels: 3, background: WHITE } })
    .composite([
      { input: await placed(left, 270), left: 0, top: 0 },
      ...(right ? [{ input: await placed(right, 90), left: half.width, top: 0 }] : []),
    ])
    .withMetadata({ density: DPI })
    .jpeg({ quality: 95, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

/**
 * Cards of one folder on sheets, one photo at a time: copies of a photo go
 * together («3buc_…»), the odd ones are paired with the next odd one.
 */
export class PolaroidSheets {
  private pending: PolaroidCardImage | null = null;
  private count = 0;

  constructor(
    private readonly folder: string,
    /** `copies`: how many times the sheet is printed (also in its name). */
    private readonly emit: (path: string, jpeg: Buffer, copies: number) => void,
  ) {}

  async add(photo: Buffer, look: PolaroidLook, copies: number): Promise<void> {
    const card = await renderPolaroidCard(photo, look);
    const pairs: number = Math.floor(copies / 2);
    if (pairs > 0) await this.sheet(card, card, pairs);
    if (copies % 2 === 0) return;
    const other = this.pending;
    this.pending = other ? null : card;
    if (other) await this.sheet(other, card, 1);
  }

  async finish(): Promise<void> {
    const last = this.pending;
    this.pending = null;
    if (last) await this.sheet(last, null, 1);
  }

  private async sheet(left: PolaroidCardImage, right: PolaroidCardImage | null, copies: number): Promise<void> {
    const jpeg = await renderPolaroidSheet(left, right);
    this.count += 1;
    this.emit(`${this.folder}/${copies > 1 ? `${copies}buc_` : ""}polaroid_${String(this.count).padStart(2, "0")}.jpg`, jpeg, copies);
  }
}

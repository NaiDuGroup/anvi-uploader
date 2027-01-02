import type { ByteReader } from "@/lib/files/tiffHead";

/**
 * Pictures that end too early (a download that broke off): a browser opens them
 * and shows the missing part white or grey without an error. Found by the
 * structure of the file. Bytes after the picture are fine: a motion photo has a
 * film there, an MPF file more pictures.
 *
 * - `whole`: the end is there, or it is none of these formats, or its structure is unusual;
 * - `cut`: picture data is missing for sure;
 * - `noEnd`: only the end mark is known to be missing — the picture may be all there.
 */
export type FileEnd = "whole" | "cut" | "noEnd";

const text = (b: Uint8Array, at: number, length: number): string => String.fromCharCode(...b.subarray(at, at + length));
const view = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);
const MAX_CHUNKS = 1_000_000;

export async function fileEnd(read: ByteReader, size: number): Promise<FileEnd> {
  const head = await read(0, 16);
  if (head[0] === 0xff && head[1] === 0xd8) {
    const tail = await read(Math.max(0, size - 2), 2);
    // Nearly every photo: no need to read all of it.
    return tail[0] === 0xff && tail[1] === 0xd9 ? "whole" : jpegEnd(await read(0, size));
  }
  if (text(head, 1, 3) === "PNG") return pngEnd(read, size);
  // The size in the header may be wrong in a file that is fine.
  if (text(head, 0, 4) === "RIFF" && text(head, 8, 4) === "WEBP") return 8 + view(head).getUint32(4, true) > size ? "noEnd" : "whole";
  return "whole";
}

/** Follows the first picture to its end mark. */
function jpegEnd(b: Uint8Array): FileEnd {
  let at = 2;
  let data = false;
  while (at < b.length) {
    if (data) at = b.indexOf(0xff, at);
    if (at < 0 || at + 1 >= b.length) return "noEnd";
    if (b[at] !== 0xff) return "whole";
    const marker: number = b[at + 1]!;
    if (marker === 0xd9) return "whole";
    if (marker === 0xff) at++;
    // Within picture data: a plain FF and the restart marks.
    else if (marker === 0 || marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) at += 2;
    else {
      if (at + 3 >= b.length) return "noEnd";
      data = marker === 0xda;
      at += 2 + ((b[at + 2]! << 8) | b[at + 3]!);
    }
  }
  return "noEnd";
}

async function pngEnd(read: ByteReader, size: number): Promise<FileEnd> {
  let at = 8;
  for (let n = 0; n < MAX_CHUNKS && at < size; n++) {
    const c = await read(at, 8);
    if (c.length < 8) break;
    const type: string = text(c, 4, 4);
    if (!/^[A-Za-z]{4}$/.test(type)) return "noEnd";
    if (type === "IEND") return "whole";
    at += 12 + view(c).getUint32(0);
    if (type === "IDAT" && at - 4 > size) return "cut";
  }
  return "noEnd";
}

/** A TIFF of directories only: per page, its NewSubfileType. */
export function tiff(pages: readonly number[], { le = true, big = false, cut = 0 } = {}): Uint8Array {
  const [count, entry, offset] = big ? [8, 20, 8] : [2, 12, 4];
  const start: number = big ? 16 : 8;
  const size: number = count + entry + offset;
  const b = new Uint8Array(start + pages.length * size);
  const v = new DataView(b.buffer);
  const put = (at: number, x: number) => (big ? v.setBigUint64(at, BigInt(x), le) : v.setUint32(at, x, le));
  b.set(le ? [0x49, 0x49] : [0x4d, 0x4d]);
  v.setUint16(2, big ? 43 : 42, le);
  if (big) v.setUint16(4, 8, le);
  put(big ? 8 : 4, start);
  pages.forEach((subfile, i) => {
    const at: number = start + i * size;
    if (big) put(at, 1);
    else v.setUint16(at, 1, le);
    v.setUint16(at + count, 254, le);
    v.setUint16(at + count + 2, 4, le);
    v.setUint32(at + count + (big ? 12 : 8), subfile, le);
    put(at + count + entry, i + 1 < pages.length ? at + size : 0);
  });
  return b.subarray(0, b.length - cut);
}

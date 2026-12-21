/**
 * The same bytes in a buffer of their own. pdf-lib's `embedJpg` reads from the
 * start of the underlying ArrayBuffer and ignores the view's offset, while Node
 * hands out small Buffers (< 4 KB) as views into a shared pool: such a JPEG
 * fails with «SOI not found in JPEG», depending on where it landed. Copies only when needed.
 */
export function ownBytes(bytes: Uint8Array): Uint8Array {
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : new Uint8Array(bytes);
}

/**
 * «Отправить заказ» pressed again after a lost answer must not make a second
 * order. Every order content gets a random id, sent as `submitId` with
 * `POST /api/orders`; the server makes one order per id. The same content keeps
 * its id however often it is sent (files are uploaded again and get new keys:
 * those are no part of it), any change gives another one. In memory only.
 */

const fileIds = new WeakMap<Blob, number>();
let nextFileId = 1;

/** Files count by the picked object itself: two files may share name, size and date. */
export function pickedFileId(file: Blob): number {
  const known: number | undefined = fileIds.get(file);
  if (known !== undefined) return known;
  fileIds.set(file, nextFileId);
  return nextFileId++;
}

/** What the customer put together, as text: equal for equal orders. */
export function contentSignature(content: unknown): string {
  return JSON.stringify(content, (_key, value: unknown) => (value instanceof Blob ? { file: pickedFileId(value) } : value));
}

/** Random UUID v4; `crypto.randomUUID` is missing in older browsers and on plain http. */
export function newSubmitId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b: Uint8Array = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex: string = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export class SubmitIds {
  /** All contents sent since the last finished order: going back to an earlier one finds its order too. */
  private ids = new Map<string, string>();

  for(content: unknown): string {
    const key: string = contentSignature(content);
    const id: string = this.ids.get(key) ?? newSubmitId();
    this.ids.set(key, id);
    return id;
  }

  /** The order is placed (or the page starts over): the same content is a new order from here. */
  clear(): void {
    this.ids.clear();
  }
}

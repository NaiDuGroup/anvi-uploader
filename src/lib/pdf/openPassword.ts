/**
 * Does a PDF ask for a password to open? One with only the owner's restrictions
 * (no printing, no copying) opens with an empty password and is not locked.
 * pdf-lib reads the page count of both (`ignoreEncryption`), so it cannot tell.
 *
 * The security handler of the PDF standard: revisions 2–4 (MD5 and RC4) and 5–6
 * (SHA-2 and AES). Works in the browser and on the server; only the encryption
 * dictionary is read, never the content.
 */

type Bytes = Uint8Array<ArrayBuffer>;

/** Padding of a password, ISO 32000-1 algorithm 2. */
const PAD = Uint8Array.from([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);

const concat = (...parts: readonly Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const same = (a: Uint8Array, b: Uint8Array, n: number): boolean => a.length >= n && b.length >= n && a.subarray(0, n).every((v, i) => v === b[i]);

const MD5_SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21] as const;
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);

/** Web Crypto has no MD5. */
export function md5(data: Uint8Array): Bytes {
  const padded = new Uint8Array(((data.length + 8) >> 6) * 64 + 64);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, (data.length * 8) >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor(data.length / 2 ** 29), true);
  const h = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
  for (let block = 0; block < padded.length; block += 64) {
    let [a, b, c, d] = h as [number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const round = i >> 4;
      const f = round === 0 ? (b & c) | (~b & d) : round === 1 ? (d & b) | (~d & c) : round === 2 ? b ^ c ^ d : c ^ (b | ~d);
      const g = round === 0 ? i : round === 1 ? (5 * i + 1) % 16 : round === 2 ? (3 * i + 5) % 16 : (7 * i) % 16;
      const sum = (a + f + MD5_K[i]! + view.getInt32(block + g * 4, true)) | 0;
      const s = MD5_SHIFTS[round * 4 + (i % 4)]!;
      [a, d, c, b] = [d, c, b, (b + ((sum << s) | (sum >>> (32 - s)))) | 0];
    }
    [a, b, c, d].forEach((v, i) => (h[i] = (h[i]! + v) | 0));
  }
  const out = new Uint8Array(16);
  h.forEach((v, i) => new DataView(out.buffer).setInt32(i * 4, v, true));
  return out;
}

function rc4(key: Uint8Array, data: Uint8Array): Bytes {
  const s = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i]! + key[i % key.length]!) & 255;
    [s[i], s[j]] = [s[j]!, s[i]!];
  }
  let i = 0;
  let j = 0;
  return Uint8Array.from(data, (v) => {
    i = (i + 1) & 255;
    j = (j + s[i]!) & 255;
    [s[i], s[j]] = [s[j]!, s[i]!];
    return v ^ s[(s[i]! + s[j]!) & 255]!;
  });
}

const sha = async (bits: 256 | 384 | 512, data: Bytes): Promise<Bytes> => new Uint8Array(await crypto.subtle.digest(`SHA-${bits}`, data));

/** ISO 32000-2 algorithm 2.B for an empty user password. */
async function hashR6(salt: Uint8Array): Promise<Bytes> {
  let k = await sha(256, concat(salt));
  for (let i = 0, last = 0; i < 64 || last > i - 32; i++) {
    const block = concat(...Array.from({ length: 64 }, () => k));
    const key = await crypto.subtle.importKey("raw", k.slice(0, 16), "AES-CBC", false, ["encrypt"]);
    // Web Crypto adds a block of padding: the standard has none.
    const e = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CBC", iv: k.slice(16, 32) }, key, block)).slice(0, block.length);
    last = e[e.length - 1]!;
    k = await sha(([256, 384, 512] as const)[e.subarray(0, 16).reduce((n, v) => n + v, 0) % 3]!, e);
  }
  return k.slice(0, 32);
}

interface Encryption {
  filter: string;
  r: number;
  /** Bytes of the file key. */
  length: number;
  o: Uint8Array;
  u: Uint8Array;
  p: number;
  id: Uint8Array;
  encryptMetadata: boolean;
}

async function opensWithoutPassword(e: Encryption): Promise<boolean> {
  // The validation salt follows the 32 bytes of the hash.
  if (e.r >= 5) return same(e.r === 5 ? await sha(256, concat(e.u.subarray(32, 40))) : await hashR6(e.u.subarray(32, 40)), e.u, 32);
  const p = new Uint8Array(4);
  new DataView(p.buffer).setInt32(0, e.p | 0, true);
  let key = md5(concat(PAD, e.o.subarray(0, 32), p, e.id, e.r >= 4 && !e.encryptMetadata ? Uint8Array.of(255, 255, 255, 255) : new Uint8Array(0)));
  const n: number = e.r === 2 ? 5 : e.length;
  if (e.r >= 3) for (let i = 0; i < 50; i++) key = md5(key.subarray(0, n));
  key = key.slice(0, n);
  if (e.r === 2) return same(rc4(key, PAD), e.u, 32);
  let v = rc4(key, md5(concat(PAD, e.id)));
  for (let i = 1; i <= 19; i++) v = rc4(key.map((b) => b ^ i), v);
  return same(v, e.u, 16);
}

const ascii = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));

function places(bytes: Uint8Array, word: string): number[] {
  const w = ascii(word);
  const out: number[] = [];
  for (let i = bytes.indexOf(w[0]!); i >= 0; i = bytes.indexOf(w[0]!, i + 1)) if (w.every((v, k) => bytes[i + k] === v)) out.push(i);
  return out;
}

const text = (bytes: Uint8Array, from: number, length: number): string => String.fromCharCode(...bytes.subarray(from, from + length));

async function encryptionOf(bytes: Uint8Array): Promise<Encryption | "unknown" | null> {
  const { PDFObjectParser, PDFContext, PDFDict, PDFName, PDFNumber, PDFString, PDFHexString, PDFArray, PDFBool } = await import("pdf-lib");
  // Read from the bytes: with packed cross-references pdf-lib cannot open such a file at all. The newest trailer is the last one.
  const parse = (at: number) => PDFObjectParser.forBytes(bytes.subarray(at, at + 20_000), PDFContext.create()).parseObject();
  const raw = (v: unknown): Uint8Array => (v instanceof PDFString || v instanceof PDFHexString ? v.asBytes() : new Uint8Array(0));
  let found = false;
  for (const at of places(bytes, "/Encrypt").reverse()) {
    const m = /^\/Encrypt\s*(?:(\d+)\s+(\d+)\s+R|(?=<<))/.exec(text(bytes, at, 64));
    if (!m) continue;
    found = true;
    const head = m[1] ? `${m[1]} ${m[2]} obj` : null;
    const objects = head ? places(bytes, head).filter((i) => !/\d/.test(text(bytes, i - 1, 1))).map((i) => i + head.length) : [at + m[0].length];
    for (const from of objects.reverse()) {
      try {
        const dict = parse(from);
        if (!(dict instanceof PDFDict)) continue;
        const get = (key: string): unknown => dict.get(PDFName.of(key));
        const num = (v: unknown): number | null => (v instanceof PDFNumber ? v.asNumber() : null);
        const filter = get("Filter");
        const ids = places(bytes, "/ID").filter((i) => /^\/ID\s*\[/.test(text(bytes, i, 16)));
        const nearest = ids.sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0];
        const id = nearest === undefined ? null : parse(nearest + 3);
        const length: number = num(get("Length")) ?? 40;
        return {
          filter: filter instanceof PDFName ? filter.asString() : "",
          r: num(get("R")) ?? 0,
          // AES and crypt filters (V 4) always have a key of 128 bits.
          length: num(get("V")) === 4 ? 16 : Math.min(16, Math.max(5, length >> 3)),
          o: raw(get("O")),
          u: raw(get("U")),
          p: num(get("P")) ?? 0,
          id: id instanceof PDFArray ? raw(id.get(0)) : new Uint8Array(0),
          encryptMetadata: get("EncryptMetadata") !== PDFBool.False,
        };
      } catch {
        // Not this one.
      }
    }
  }
  return found ? "unknown" : null;
}

/** True only when it is certain: a file that cannot be read is not called locked. */
export async function pdfNeedsPassword(data: ArrayBuffer | Uint8Array): Promise<boolean> {
  try {
    const e = await encryptionOf(data instanceof Uint8Array ? data : new Uint8Array(data));
    if (e === null || e === "unknown") return false;
    if (e.filter !== "/Standard") return e.filter !== "";
    if (e.u.length < (e.r >= 5 ? 48 : 16) || e.r < 2 || e.r > 6) return false;
    return !(await opensWithoutPassword(e));
  } catch (error) {
    console.warn("[pdf] encryption not read:", error);
    return false;
  }
}

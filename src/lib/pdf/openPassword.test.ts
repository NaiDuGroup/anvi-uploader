import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PDFDocument, PDFHexString } from "pdf-lib";
import { beforeAll, describe, expect, it } from "vitest";
import { md5, pdfNeedsPassword } from "./openPassword";

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(path.resolve(__dirname, "../../../tests/fixtures/pdf", name)));

/** A PDF of AES-256 (revision 6) or revision 5, made by hand with node's crypto. */
async function aes256(userPassword: string, r: 5 | 6, objectStreams = false): Promise<Uint8Array> {
  const hash = (salt: Buffer): Buffer => {
    const pass = Buffer.from(userPassword);
    let k = createHash("sha256").update(pass).update(salt).digest();
    if (r === 5) return k;
    for (let i = 0, last = 0; i < 64 || last > i - 32; i++) {
      const c = createCipheriv("aes-128-cbc", k.subarray(0, 16), k.subarray(16, 32)).setAutoPadding(false);
      const e = Buffer.concat([c.update(Buffer.concat(Array.from({ length: 64 }, () => Buffer.concat([pass, k])))), c.final()]);
      last = e[e.length - 1]!;
      k = createHash(["sha256", "sha384", "sha512"][Number(BigInt(`0x${e.subarray(0, 16).toString("hex")}`) % BigInt(3))]!).update(e).digest();
    }
    return k.subarray(0, 32);
  };
  const d = await PDFDocument.create();
  d.addPage();
  const [salt, keySalt] = [randomBytes(8), randomBytes(8)];
  const hex = (b: Buffer) => PDFHexString.of(b.toString("hex"));
  const c = d.context;
  c.trailerInfo.ID = c.obj([hex(randomBytes(16)), hex(randomBytes(16))]);
  c.trailerInfo.Encrypt = c.register(
    c.obj({ Filter: "Standard", V: 5, R: r, Length: 256, P: -4, CF: { StdCF: { CFM: "AESV3", AuthEvent: "DocOpen", Length: 32 } }, StmF: "StdCF", StrF: "StdCF", U: hex(Buffer.concat([hash(salt), salt, keySalt])), UE: hex(randomBytes(32)), O: hex(randomBytes(48)), OE: hex(randomBytes(32)), Perms: hex(randomBytes(16)) }),
  );
  return d.save({ useObjectStreams: objectStreams });
}

describe("pdfNeedsPassword", () => {
  let pdfjsLocked: (bytes: Uint8Array) => Promise<boolean>;
  beforeAll(async () => {
    // pdf.js asks for it as it loads; nothing is drawn here.
    (globalThis as { DOMMatrix?: unknown }).DOMMatrix ??= class {};
    (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    pdfjsLocked = (bytes) =>
      pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise.then(
        () => false,
        (e: Error) => e.name === "PasswordException",
      );
  });

  it("md5 is md5, whatever the length", () => {
    for (let n = 0; n < 200; n += 1) {
      const data = new Uint8Array(randomBytes(n));
      expect(Buffer.from(md5(data)).toString("hex")).toBe(createHash("md5").update(data).digest("hex"));
    }
  });

  it("files of macOS: 40 and 128 bits, with a password and with the owner's restrictions only", async () => {
    for (const [name, locked] of [["password-40.pdf", true], ["password-128.pdf", true], ["owner-only-40.pdf", false], ["owner-only-128.pdf", false]] as const) {
      const bytes = fixture(name);
      expect([name, await pdfNeedsPassword(bytes), await pdfjsLocked(bytes)]).toEqual([name, locked, locked]);
    }
  });

  it("AES-256: as pdf.js says", async () => {
    for (const r of [5, 6] as const) {
      for (const pass of ["secret", ""]) {
        const bytes = await aes256(pass, r);
        expect([r, pass, await pdfNeedsPassword(bytes)]).toEqual([r, pass, pass !== ""]);
        expect(await pdfjsLocked(bytes)).toBe(pass !== "");
      }
    }
  });

  it("packed cross-references", async () => {
    expect([await pdfNeedsPassword(await aes256("secret", 6, true)), await pdfNeedsPassword(await aes256("", 6, true))]).toEqual([true, false]);
  });

  it("no encryption, a made-up or a broken one, no PDF at all: not locked", async () => {
    const d = await PDFDocument.create();
    d.addPage();
    const plain = await d.save();
    d.context.trailerInfo.Encrypt = d.context.obj({ Filter: "Standard", V: 1, R: 2 });
    const half = await d.save({ useObjectStreams: false });
    for (const bytes of [plain, half, new Uint8Array(0), new TextEncoder().encode("/Encrypt 5 0 R and nothing else")]) expect(await pdfNeedsPassword(bytes)).toBe(false);
  });
});

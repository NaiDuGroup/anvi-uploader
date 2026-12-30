import { S3Client } from "@aws-sdk/client-s3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PART = 16 * 1024 * 1024;

/** A fake bucket behind the S3 client: remembers the commands and the parts. */
function fakeBucket(failPart = 0) {
  const calls: string[] = [];
  const parts: Buffer[] = [];
  let completed: unknown = null;
  vi.spyOn(S3Client.prototype, "send").mockImplementation((async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
    calls.push(cmd.constructor.name);
    if (cmd.constructor.name === "CreateMultipartUploadCommand") return { UploadId: "u1" };
    if (cmd.constructor.name === "UploadPartCommand") {
      if (cmd.input.PartNumber === failPart) throw new Error("part refused");
      parts.push(Buffer.from(cmd.input.Body as Buffer));
      return { ETag: `e${String(cmd.input.PartNumber)}` };
    }
    if (cmd.constructor.name === "CompleteMultipartUploadCommand") completed = cmd.input.MultipartUpload;
    return {};
  }) as never);
  return { calls, parts, completed: () => completed };
}

async function* chunks(total: number, size: number) {
  for (let at = 0; at < total; at += size) yield new Uint8Array(Math.min(size, total - at)).fill((at / size) % 251);
}

describe("putObjectStream", () => {
  beforeEach(() => {
    vi.stubEnv("R2_ACCOUNT_ID", "unit-test");
    vi.stubEnv("R2_ACCESS_KEY_ID", "x");
    vi.stubEnv("R2_SECRET_ACCESS_KEY", "x");
    vi.stubEnv("R2_BUCKET_NAME", "bucket");
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("sends equal parts and a shorter last one, in order, nothing lost", async () => {
    const { putObjectStream } = await import("./r2");
    const bucket = fakeBucket();
    const total = PART * 2 + 12_345;
    expect(await putObjectStream("layouts/a.zip", chunks(total, 700_001), "application/zip")).toBe(total);
    expect(bucket.parts.map((p) => p.length)).toEqual([PART, PART, 12_345]);
    const want: Uint8Array[] = [];
    for await (const c of chunks(total, 700_001)) want.push(c);
    expect(Buffer.concat(bucket.parts).equals(Buffer.concat(want))).toBe(true);
    expect(bucket.completed()).toEqual({ Parts: [1, 2, 3].map((n) => ({ ETag: `e${n}`, PartNumber: n })) });
  });

  it("a refused part or a broken stream aborts the upload and throws", async () => {
    const { putObjectStream } = await import("./r2");
    const refused = fakeBucket(2);
    await expect(putObjectStream("k", chunks(PART * 2, 1_000_000), "application/zip")).rejects.toThrow("part refused");
    expect(refused.calls.at(-1)).toBe("AbortMultipartUploadCommand");
    vi.restoreAllMocks();
    const broken = fakeBucket();
    async function* bad() {
      yield new Uint8Array(10);
      throw new Error("stream broke");
    }
    await expect(putObjectStream("k", bad(), "application/zip")).rejects.toThrow("stream broke");
    expect(broken.calls).toEqual(["CreateMultipartUploadCommand", "AbortMultipartUploadCommand"]);
  });
});

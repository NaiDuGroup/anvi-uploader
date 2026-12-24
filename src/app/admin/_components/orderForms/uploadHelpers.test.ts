import { describe, expect, it } from "vitest";
import { uploadOncePerFile } from "./uploadHelpers";

describe("uploadOncePerFile", () => {
  it("uploads a file shared by two rows once and gives both the same key", async () => {
    const calls: string[] = [];
    const upload = uploadOncePerFile(async (f: File) => {
      calls.push(f.name);
      return { fileName: f.name, fileUrl: `uploads/${calls.length}-${f.name}` };
    });
    const logo = new File(["x"], "logo.png");
    const other = new File(["y"], "other.png");
    const [a, b, c] = await Promise.all([upload(logo), upload(logo), upload(other)]);
    expect(calls).toEqual(["logo.png", "other.png"]);
    expect(a).toBe(b);
    expect(c.fileUrl).not.toBe(a.fileUrl);
  });

  it("tries a failed upload again", async () => {
    let n = 0;
    const upload = uploadOncePerFile(async (f: File) => {
      n += 1;
      if (n === 1) throw new Error("network");
      return f.name;
    });
    const f = new File(["x"], "a.png");
    await expect(upload(f)).rejects.toThrow("network");
    await expect(upload(f)).resolves.toBe("a.png");
    expect(n).toBe(2);
  });
});

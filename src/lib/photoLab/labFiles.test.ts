import { describe, expect, it } from "vitest";
import { chisinauMinutes, expectedReadyAt, labCutoffState, shipmentFolderName } from "./labDates";
import { isEmailAddress, labDownloadUrl, labEmail, parseEmailCopies } from "./labEmail";
import { labFingerprintSource, LabFileNamer, labGroups, planLabLine } from "./labFiles";

const file = (id: string, paperType: string | null, copies = 1, fileUrl = `uploads/${id}.jpg`) => ({ id, fileUrl, fileName: `Ion Popescu 069123456 ${id}.jpg`, copies, paperType });
const line = (items: Record<string, unknown>[], files: ReturnType<typeof file>[], labFinish: string | null = null) => ({
  shopLineData: { kind: "print", quote: { kind: "print", mode: "photo", items }, printItems: files.map((f) => ({ fileKey: f.fileUrl, fileName: f.fileName, total: 1 })) },
  labFinish,
  files,
});

describe("planLabLine", () => {
  it("one folder per size and paper; magnets and polaroids apart", () => {
    const l = line(
      [
        { size: "10x15", finish: "glossy", copies: 3 },
        { size: "10x15", finish: "matte", copies: 1 },
        { size: "13x18", finish: "glossy", copies: 2 },
        { size: "10x15", finish: "glossy", copies: 1, magnet: true },
        { size: "polaroid", finish: "matte", copies: 2 },
      ],
      [file("a", "other:10x15", 3), file("b", "other:10x15"), file("c", "other:13x18", 2), file("d", "other:10x15"), file("e", "other:7.5x10", 2)],
    );
    const plan = planLabLine(l);
    expect(plan.blocks).toEqual([]);
    expect(plan.files.map((f) => f.folder)).toEqual(["10x15 gleanet", "10x15 mat", "13x18 gleanet", "Magnet 10x15 gleanet", "Polaroid 10x15 mat"]);
    expect(labGroups(plan.files).find((g) => g.folder === "10x15 gleanet")).toEqual({ folder: "10x15 gleanet", photos: 3 });
  });
  it("blocks what it does not know instead of guessing or dropping", () => {
    const bare = { shopLineData: null, labFinish: null };
    expect(planLabLine({ ...bare, files: [] }).blocks).toEqual([{ code: "no_files", fileNames: [] }]);
    expect(planLabLine({ ...bare, files: [file("a", "other:10x15")] }).blocks[0]?.code).toBe("unknown_paper");
    expect(planLabLine({ ...bare, labFinish: "matte", files: [file("a", "other:10x15")] })).toMatchObject({ blocks: [], files: [{ folder: "10x15 mat" }] });
    expect(planLabLine({ ...bare, labFinish: "matte", files: [file("a", "A4"), file("b", null)] }).blocks).toMatchObject([{ code: "unknown_format", fileNames: [expect.any(String), expect.any(String)] }]);
    expect(planLabLine({ ...bare, labFinish: "matte", files: [file("a", "other:10x15", 1, "https://example.com/a.jpg")] }).blocks[0]?.code).toBe("external_link");
    expect(planLabLine({ ...bare, labFinish: "matte", files: [file("a", "other:10x15", 0)] }).blocks[0]?.code).toBe("bad_copies");
  });
  it("fingerprint: changes with the file, copies, size and paper, not with the order of files", () => {
    const src = (f: ReturnType<typeof file>[], fin = "matte") => labFingerprintSource({ shopLineData: null, labFinish: fin, files: f });
    const base = src([file("a", "other:10x15"), file("b", "other:10x15")]);
    expect(src([file("b", "other:10x15"), file("a", "other:10x15")])).toBe(base);
    for (const other of [src([file("a", "other:10x15", 2), file("b", "other:10x15")]), src([file("a", "other:13x18"), file("b", "other:10x15")]), src([file("a", "other:10x15"), file("b", "other:10x15")], "glossy"), src([file("a", "other:10x15"), file("c", "other:10x15")])]) {
      expect(other).not.toBe(base);
    }
  });
});

describe("paths", () => {
  it("a file per copy, numbered per order across its lines, no customer's words", () => {
    const n = new LabFileNamer("Peciati 30.12");
    expect(n.paths("10x15 gleanet", 12545, 1)).toEqual(["Peciati 30.12/10x15 gleanet/12545/12545-001.jpg"]);
    expect(n.paths("10x15 gleanet", 12545, 3)).toEqual([1, 2, 3].map((i) => `Peciati 30.12/10x15 gleanet/12545/12545-002_${i}.jpg`));
    expect(n.paths("10x15 mat", 12545, 1)).toEqual(["Peciati 30.12/10x15 mat/12545/12545-001.jpg"]);
    expect(n.paths("10x15 gleanet", 12546, 1)).toEqual(["Peciati 30.12/10x15 gleanet/12546/12546-001.jpg"]);
  });
  it("second shipment of a day has its own name", () => {
    expect(shipmentFolderName("2026-12-30", 0)).toBe("Peciati 30.12");
    expect(shipmentFolderName("2026-12-30", 1)).toBe("Peciati 30.12 (2)");
  });
});

describe("the lab's day", () => {
  it("cut-off by the Chisinau clock, winter and summer", () => {
    for (const [reminder, passed, before] of [
      ["2026-12-30T15:00:00Z", "2026-12-30T15:11:00Z", "2026-12-30T14:59:00Z"],
      ["2026-07-01T14:00:00Z", "2026-07-01T14:11:00Z", "2026-07-01T13:59:00Z"],
    ] as const) {
      expect(labCutoffState(new Date(before))).toBeNull();
      expect(labCutoffState(new Date(reminder))).toBe("now");
      expect(labCutoffState(new Date(passed))).toBe("passed");
    }
  });
  it("ready the next day at 12:00, a day later after the cut-off, over a clock change too", () => {
    expect(expectedReadyAt(new Date("2026-12-30T15:10:00Z")).toISOString()).toBe("2026-12-31T10:00:00.000Z");
    expect(expectedReadyAt(new Date("2026-12-30T15:11:00Z")).toISOString()).toBe("2027-01-01T10:00:00.000Z");
    expect(chisinauMinutes(expectedReadyAt(new Date("2027-03-27T10:00:00Z")))).toBe(12 * 60);
  });
});

describe("e-mail", () => {
  it("has the folders, the count and the link; escapes the studio's text", () => {
    const m = labEmail({
      settings: { email: "lab@example.test", emailCopies: ["a@example.test"], subject: "ANVI", message: "Bună <ziua>" },
      folderName: "Peciati 30.12",
      groups: [{ folder: "10x15 gleanet", photos: 24 }, { folder: "10x15 mat", photos: 3 }],
      token: "tok",
      expiresAt: new Date("2027-01-13T12:00:00Z"),
      bytes: 5_000_000,
      env: { ADMIN_PUBLIC_BASE_URL: "https://staff.example.test/" },
    });
    expect(m.subject).toBe("ANVI – Peciati 30.12");
    expect([m.to, m.bcc]).toEqual(["lab@example.test", ["a@example.test"]]);
    expect(m.text + m.html).not.toContain("a@example.test");
    expect(m.text).toContain("10x15 gleanet: 24");
    expect(m.text).toContain("Total: 27");
    expect(m.text).toContain("https://staff.example.test/api/photo-lab/tok");
    expect(m.text).toContain("13.01");
    expect(m.html).toContain("Bună &lt;ziua&gt;");
    expect(labDownloadUrl("t", {})).toMatch(/^https:\/\/.+\/api\/photo-lab\/t$/);
  });

  it("copies: comma separated, checked, without repeats and the lab itself, five at most", () => {
    const parse = (t: string) => parseEmailCopies(t, "Lab@example.test");
    expect(parse(" ")).toEqual({ ok: true, list: [] });
    expect(parse("a@example.test, B@example.test,a@EXAMPLE.test, lab@example.test,")).toEqual({ ok: true, list: ["a@example.test", "B@example.test"] });
    expect(parse("a@example.test, wrong")).toEqual({ ok: false, error: "bad_copy", value: "wrong" });
    const n = (k: number) => Array.from({ length: k }, (_, i) => `c${i}@example.test`).join(",");
    expect(parse(n(5))).toMatchObject({ ok: true });
    expect(parse(`${n(5)}, c0@example.test, lab@example.test`)).toMatchObject({ ok: true });
    expect(parse(n(6))).toEqual({ ok: false, error: "too_many_copies" });
  });

  it("refuses addresses the mail provider would refuse", () => {
    for (const v of ["a.b+c@mail.example.test", "x_1@ex-ample.test"]) expect(isEmailAddress(v), v).toBe(true);
    for (const v of ["a@b", "a..b@example.test", ".a@example.test", "a@-example.test", "a@example..test", "a b@example.test", "a@b@example.test", "Имя@example.test", "a@example.t", "Ana <a@example.test>"]) {
      expect(isEmailAddress(v), v).toBe(false);
    }
  });
});

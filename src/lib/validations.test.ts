import { describe, it, expect } from "vitest";
import {
  createOrderSchema,
  dealerWizardOrderSchema,
  dealerOrderUpdateSchema,
  createAdminOrderSchema,
  updateAdminOrderSchema,
  updateOrderSchema,
  getClientVisibleStatus,
  ORDER_STATUSES,
  fileSchema,
  guestOrderFieldIssues,
  isGuestFileUrl,
  isOrderUploadKey,
  zodIssuePaths,
} from "./validations";
import {
  GUEST_MAX_COPIES,
  GUEST_PRODUCT_MAX_QUANTITY,
  isValidOrderPhone,
} from "./guestOrderLimits";
import { buildUploadKey, sanitizeUploadFileName } from "./uploads/uploadScopePolicy";

const validFile = {
  fileName: "doc.pdf",
  fileUrl: "uploads/key-1",
  copies: 1,
  color: "bw" as const,
  paperType: "A4",
};

describe("createOrderSchema", () => {
  it("accepts minimal valid payload", () => {
    const parsed = createOrderSchema.parse({
      phone: "+37379123456",
      files: [validFile],
    });
    expect(parsed.phone).toBe("+37379123456");
    expect(parsed.files).toHaveLength(1);
  });

  it("rejects phone shorter than 8 chars", () => {
    expect(() =>
      createOrderSchema.parse({ phone: "+123456", files: [validFile] }),
    ).toThrow();
  });

  it("accepts the guest consent and keeps it optional", () => {
    const withConsent = createOrderSchema.parse({
      phone: "+37379123456",
      files: [validFile],
      consent: { files: true, data: true, version: "2026-11-05" },
    });
    expect(withConsent.consent?.version).toBe("2026-11-05");
    expect(createOrderSchema.parse({ phone: "+37379123456", files: [validFile] }).consent).toBeUndefined();
  });

  it("rejects a consent that was not given", () => {
    expect(() =>
      createOrderSchema.parse({
        phone: "+37379123456",
        files: [validFile],
        consent: { files: true, data: false, version: "2026-11-05" },
      }),
    ).toThrow();
  });

  it("rejects empty files array", () => {
    expect(() =>
      createOrderSchema.parse({ phone: "+37379123456", files: [] }),
    ).toThrow();
  });

  it("rejects notes over 500 chars", () => {
    expect(() =>
      createOrderSchema.parse({
        phone: "+37379123456",
        notes: "x".repeat(501),
        files: [validFile],
      }),
    ).toThrow();
  });

  it("requires mugProductId when productType is mug", () => {
    expect(() =>
      createOrderSchema.parse({
        phone: "+37379123456",
        productType: "mug",
        files: [validFile],
      }),
    ).toThrow();
  });

  it("allows mug orders with mugOther instead of mugProductId", () => {
    const parsed = createOrderSchema.parse({
      phone: "+37379123456",
      productType: "mug",
      mugOther: true,
      files: [validFile],
    });
    expect(parsed.mugOther).toBe(true);
  });
});

describe("createAdminOrderSchema", () => {
  it("accepts optional clientName", () => {
    const parsed = createAdminOrderSchema.parse({
      phone: "+37379123456",
      clientName: "Ion",
      files: [validFile],
    });
    expect(parsed.clientName).toBe("Ion");
  });

  it("rejects clientName over 100 chars", () => {
    expect(() =>
      createAdminOrderSchema.parse({
        phone: "+37379123456",
        clientName: "x".repeat(101),
        files: [validFile],
      }),
    ).toThrow();
  });
});

const minimalMugLayout = {
  templateId: "text_photo",
  text: "",
  fontFamily: "Roboto",
  textColor: "#000000",
  backgroundColor: "transparent",
  photoUrls: [] as string[],
  photoSettings: [] as Array<{
    fitMode: "cover" | "contain";
    alignment: "left" | "center" | "right";
  }>,
};

const UUID_MUG = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";
const UUID_FILE = "b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22";

describe("updateAdminOrderSchema", () => {
  it("accepts minimal paper line with new file", () => {
    const parsed = updateAdminOrderSchema.parse({
      phone: "+37379123456",
      lines: [
        {
          productType: "paper_print",
          files: [validFile],
        },
      ],
    });
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0].productType).toBe("paper_print");
  });

  it("accepts nullable clientId", () => {
    const parsed = updateAdminOrderSchema.parse({
      phone: "+37379123456",
      clientId: null,
      lines: [
        {
          productType: "paper_print",
          files: [validFile],
        },
      ],
    });
    expect(parsed.clientId).toBeNull();
  });

  it("accepts mug line with mugProductId and layout", () => {
    const parsed = updateAdminOrderSchema.parse({
      phone: "+37379123456",
      lines: [
        {
          productType: "mug",
          mugProductId: UUID_MUG,
          mugLayoutData: minimalMugLayout,
          files: [
            {
              fileName: "m.png",
              fileUrl: "uploads/m",
              copies: 2,
              color: "color" as const,
            },
          ],
        },
      ],
    });
    expect(parsed.lines[0].mugProductId).toBe(UUID_MUG);
  });

  it("accepts existing file patch by fileId", () => {
    const parsed = updateAdminOrderSchema.parse({
      phone: "+37379123456",
      lines: [
        {
          productType: "paper_print",
          files: [{ fileId: UUID_FILE, copies: 3 }],
        },
      ],
    });
    expect(parsed.lines[0].files[0]).toMatchObject({
      fileId: UUID_FILE,
      copies: 3,
    });
  });

  it("rejects empty lines", () => {
    expect(() =>
      updateAdminOrderSchema.parse({
        phone: "+37379123456",
        lines: [],
      }),
    ).toThrow();
  });

  it("rejects mug without product and without mugOther", () => {
    expect(() =>
      updateAdminOrderSchema.parse({
        phone: "+37379123456",
        lines: [
          {
            productType: "mug",
            files: [validFile],
          },
        ],
      }),
    ).toThrow();
  });

  it("rejects short phone", () => {
    expect(() =>
      updateAdminOrderSchema.parse({
        phone: "+123",
        lines: [
          {
            productType: "paper_print",
            files: [validFile],
          },
        ],
      }),
    ).toThrow();
  });
});

describe("updateOrderSchema", () => {
  it("accepts each known status", () => {
    for (const status of ORDER_STATUSES) {
      const parsed = updateOrderSchema.parse({ status });
      expect(parsed.status).toBe(status);
    }
  });

  it("rejects unknown status", () => {
    expect(() =>
      updateOrderSchema.parse({ status: "UNKNOWN_STATUS" }),
    ).toThrow();
  });

  it("accepts nullable clientName", () => {
    const parsed = updateOrderSchema.parse({ clientName: null });
    expect(parsed.clientName).toBeNull();
  });

  it("accepts removeFileIds array of UUIDs", () => {
    const id1 = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";
    const id2 = "b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22";
    const parsed = updateOrderSchema.parse({ removeFileIds: [id1, id2] });
    expect(parsed.removeFileIds).toEqual([id1, id2]);
  });

  it("rejects removeFileIds with non-UUID strings", () => {
    expect(() =>
      updateOrderSchema.parse({ removeFileIds: ["not-a-uuid"] }),
    ).toThrow();
  });

  it("accepts empty removeFileIds array", () => {
    const parsed = updateOrderSchema.parse({ removeFileIds: [] });
    expect(parsed.removeFileIds).toEqual([]);
  });

  it("accepts addFiles array with valid file entries", () => {
    const parsed = updateOrderSchema.parse({
      addFiles: [
        { fileName: "new.pdf", fileUrl: "uploads/new-key", copies: 3, color: "color", paperType: "A3" },
      ],
    });
    expect(parsed.addFiles).toHaveLength(1);
    expect(parsed.addFiles![0].copies).toBe(3);
    expect(parsed.addFiles![0].color).toBe("color");
  });

  it("rejects addFiles entry with missing fileName", () => {
    expect(() =>
      updateOrderSchema.parse({
        addFiles: [{ fileUrl: "key", copies: 1, color: "bw" }],
      }),
    ).toThrow();
  });

  it("rejects addFiles entry with copies < 1", () => {
    expect(() =>
      updateOrderSchema.parse({
        addFiles: [{ fileName: "f.pdf", fileUrl: "key", copies: 0, color: "bw" }],
      }),
    ).toThrow();
  });

  it("accepts updateFiles array with valid entries", () => {
    const id = "c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33";
    const parsed = updateOrderSchema.parse({
      updateFiles: [{ id, copies: 5, color: "color", paperType: "A0" }],
    });
    expect(parsed.updateFiles).toHaveLength(1);
    expect(parsed.updateFiles![0].copies).toBe(5);
  });

  it("accepts updateFiles with partial fields", () => {
    const id = "c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33";
    const parsed = updateOrderSchema.parse({
      updateFiles: [{ id, color: "bw" }],
    });
    expect(parsed.updateFiles![0].copies).toBeUndefined();
    expect(parsed.updateFiles![0].color).toBe("bw");
  });

  it("rejects updateFiles with non-UUID id", () => {
    expect(() =>
      updateOrderSchema.parse({
        updateFiles: [{ id: "bad-id", copies: 1 }],
      }),
    ).toThrow();
  });

  it("accepts combined field + file operations", () => {
    const parsed = updateOrderSchema.parse({
      phone: "+37379000000",
      // `Order.price` is `Decimal(12, 2)?` since the
      // `decimal_order_prices` migration. The schema accepts whole-lei
      // integers (legacy values) and 2-decimal bani values alike.
      price: 200,
      removeFileIds: ["a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11"],
      addFiles: [{ fileName: "x.pdf", fileUrl: "uploads/x", copies: 1, color: "bw" }],
      updateFiles: [{ id: "c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33", copies: 10 }],
    });
    expect(parsed.phone).toBe("+37379000000");
    expect(parsed.removeFileIds).toHaveLength(1);
    expect(parsed.addFiles).toHaveLength(1);
    expect(parsed.updateFiles).toHaveLength(1);
  });

  it("accepts decimal MDL prices with bani precision", () => {
    // 2-decimal place is the maximum precision we allow; this is the
    // primary motivation for the `decimal_order_prices` migration.
    const parsed = updateOrderSchema.parse({
      price: 1.5,
    });
    expect(parsed.price).toBe(1.5);

    const parsed2 = updateOrderSchema.parse({ price: 100.99 });
    expect(parsed2.price).toBe(100.99);
  });

  it("rejects prices with more than 2 decimal places", () => {
    expect(() => updateOrderSchema.parse({ price: 1.234 })).toThrow();
  });

  it("rejects negative prices", () => {
    expect(() => updateOrderSchema.parse({ price: -1 })).toThrow();
  });
});

describe("getClientVisibleStatus", () => {
  it.each([
    ["NEW", "accepted"],
    ["IN_PROGRESS", "accepted"],
    ["SENT_TO_WORKSHOP", "queued"],
    ["WORKSHOP_PRINTING", "printing"],
    ["WORKSHOP_READY", "readyInWorkshop"],
    ["READY_IN_STUDIO", "readyInStudio"],
    ["RETURNED_TO_STUDIO", "readyInStudio"],
    ["DELIVERED", "delivered"],
    ["ISSUE", "issue"],
  ] as const)("maps %s to %s", (internal, visible) => {
    expect(getClientVisibleStatus(internal)).toBe(visible);
  });

  it("covers every internal status", () => {
    for (const s of ORDER_STATUSES) {
      expect(getClientVisibleStatus(s)).not.toBe("cancelled");
    }
  });

  it("treats an unknown status as accepted", () => {
    expect(getClientVisibleStatus("SOMETHING_NEW")).toBe("accepted");
  });
});

describe("flyer lines", () => {
  const flyerLine = {
    productType: "flyer" as const,
    sheetPaperId: "11111111-1111-4111-8111-111111111111",
    quantity: 40,
    cardSides: "one" as const,
    cardPresetId: "flyer_a6" as const,
    files: [{ ...validFile, paperType: "business_card_front" }],
  };

  it("accepts a flyer line with a flyer preset", () => {
    const parsed = createOrderSchema.parse({ lines: [flyerLine] });
    expect(parsed.lines?.[0]?.productType).toBe("flyer");
  });

  it("accepts a flyer run above the business-card cap", () => {
    expect(() =>
      createOrderSchema.parse({ lines: [{ ...flyerLine, quantity: 8000 }] }),
    ).not.toThrow();
  });

  it("rejects a business-card preset on a flyer line", () => {
    expect(() =>
      createOrderSchema.parse({
        lines: [{ ...flyerLine, cardPresetId: "trim_90x50" }],
      }),
    ).toThrow(/bc_preset_unknown/);
  });

  it("rejects a flyer without paper", () => {
    expect(() =>
      createOrderSchema.parse({
        lines: [{ ...flyerLine, sheetPaperId: undefined }],
      }),
    ).toThrow(/bc_paper_required/);
  });
});

describe("UV print lines", () => {
  const uvFile = { ...validFile, color: "color" as const, paperType: "uv:z1" };
  const uv = {
    source: "client" as const,
    clientItem: { description: "бутылка 0,5 л" },
    quantity: 3,
    zones: [{ id: "z1", placement: "front" as const, widthCm: 8, heightCm: 5, whiteLayers: 1, varnish: true }],
  };

  it("admin create accepts a UV line with its details and rejects one without", () => {
    const parsed = createAdminOrderSchema.parse({
      phone: "+37379123456",
      lines: [{ productType: "uv_print", customerType: "dealer", uv, files: [uvFile] }],
    });
    expect(parsed.lines?.[0]?.uv?.zones[0]).toMatchObject({ whiteLayers: 1, varnish: true });
    const res = createAdminOrderSchema.safeParse({
      phone: "+37379123456",
      lines: [{ productType: "uv_print", files: [uvFile] }],
    });
    expect(res.success).toBe(false);
    expect(JSON.stringify(res.error?.issues)).toContain("uv_details_required");
  });

  it("admin update accepts a UV line", () => {
    expect(
      updateAdminOrderSchema.safeParse({
        phone: "+37379123456",
        lines: [{ productType: "uv_print", uv, files: [uvFile] }],
      }).success,
    ).toBe(true);
  });

  it("cabinet and legacy flat bodies cannot order UV", () => {
    const cabinet = createOrderSchema.safeParse({
      phone: "+37379123456",
      lines: [{ productType: "uv_print", files: [uvFile] }],
    });
    expect(cabinet.success).toBe(false);
    expect(JSON.stringify(cabinet.error?.issues)).toContain("uv_admin_only");
    const legacy = createAdminOrderSchema.safeParse({ phone: "+37379123456", productType: "uv_print", files: [uvFile] });
    expect(legacy.success).toBe(false);
  });
});

describe("sublimation lines", () => {
  const sublFile = { ...validFile, color: "color" as const, paperType: "sublimation" };
  const sublimation = { variantId: "00000000-0000-4000-8000-000000000020", quantity: 2 };

  it("admin create / update accept a sublimation line with its blank and reject one without", () => {
    const parsed = createAdminOrderSchema.parse({
      phone: "+37379123456",
      lines: [{ productType: "sublimation_print", customerType: "dealer", sublimation, files: [sublFile] }],
    });
    expect(parsed.lines?.[0]?.sublimation).toEqual(sublimation);
    const res = createAdminOrderSchema.safeParse({
      phone: "+37379123456",
      lines: [{ productType: "sublimation_print", files: [sublFile] }],
    });
    expect(JSON.stringify(res.error?.issues)).toContain("subl_details_required");
    expect(
      updateAdminOrderSchema.safeParse({
        phone: "+37379123456",
        lines: [{ productType: "sublimation_print", sublimation, files: [sublFile] }],
      }).success,
    ).toBe(true);
    expect(
      createAdminOrderSchema.safeParse({
        phone: "+37379123456",
        lines: [{ productType: "sublimation_print", sublimation: { ...sublimation, quantity: 0 }, files: [sublFile] }],
      }).success,
    ).toBe(false);
  });

  it("the cabinet and legacy flat bodies cannot order sublimation", () => {
    const cabinet = createOrderSchema.safeParse({
      phone: "+37379123456",
      lines: [{ productType: "sublimation_print", files: [sublFile] }],
    });
    expect(JSON.stringify(cabinet.error?.issues)).toContain("subl_admin_only");
    expect(
      createAdminOrderSchema.safeParse({ phone: "+37379123456", productType: "sublimation_print", files: [sublFile] }).success,
    ).toBe(false);
  });
});

describe("fileSchema (guest file names)", () => {
  it("strips control characters and <>\" from the display name", () => {
    const parsed = fileSchema.parse({ ...validFile, fileName: '<img src=x onerror="alert(1)">\u0007.png' });
    expect(parsed.fileName).toBe("img src=x onerror=alert(1).png");
  });

  it("keeps Cyrillic / Romanian names and apostrophes", () => {
    expect(fileSchema.parse({ ...validFile, fileName: "банер 3x1 – Ștefan's.tif" }).fileName).toBe(
      "банер 3x1 – Ștefan's.tif",
    );
  });

  it("truncates long names to 255 keeping the extension", () => {
    const parsed = fileSchema.parse({ ...validFile, fileName: `${"a".repeat(400)}.pdf` });
    expect(parsed.fileName.length).toBe(255);
    expect(parsed.fileName.endsWith(".pdf")).toBe(true);
  });

  it("rejects names that are empty after cleaning and absurdly long input", () => {
    expect(fileSchema.safeParse({ ...validFile, fileName: '<>"' }).success).toBe(false);
    expect(fileSchema.safeParse({ ...validFile, fileName: "a".repeat(2000) }).success).toBe(false);
  });

  it("caps fileUrl at 2048", () => {
    expect(fileSchema.safeParse({ ...validFile, fileUrl: `https://x.md/${"a".repeat(2030)}` }).success).toBe(true);
    expect(fileSchema.safeParse({ ...validFile, fileUrl: "a".repeat(2049) }).success).toBe(false);
  });

  it("bounds copies at the admin cap and paperType at 100", () => {
    expect(fileSchema.safeParse({ ...validFile, copies: 1_000_000 }).success).toBe(true);
    expect(fileSchema.safeParse({ ...validFile, copies: 1_000_001 }).success).toBe(false);
    expect(fileSchema.safeParse({ ...validFile, copies: 0 }).success).toBe(false);
    expect(fileSchema.safeParse({ ...validFile, paperType: "other:8.89x10.16" }).success).toBe(true);
    expect(fileSchema.safeParse({ ...validFile, paperType: "x".repeat(101) }).success).toBe(false);
  });
});

describe("guest order checks", () => {
  const key = buildUploadKey("uploads", sanitizeUploadFileName("банер 3x1 – Ștefan's (1).pdf"), 1778657608040, "zAnrGJal");
  const guest = (over: Record<string, unknown> = {}, file: Record<string, unknown> = {}) =>
    guestOrderFieldIssues(
      createOrderSchema.parse({ phone: "079 545 631", files: [{ ...validFile, fileUrl: key, ...file }], ...over }),
    );

  it("accepts the phones walk-ins type", () => {
    for (const p of [
      "079545631",
      "079 545 631",
      "+37379545631",
      "+373 (79) 545-631",
      "0 (79) 54-56-31",
      "‪+373 621 10 046‬",
      "0681 66 859  inna",
      "  069123456  ",
    ]) {
      expect(isValidOrderPhone(p), p).toBe(true);
    }
  });

  it("refuses phones without 8–15 digits or longer than 32 characters", () => {
    for (const p of ["1234567", "Ольга Басараб", "********", "0000000000000000", "+37360805641, +380939704605", `079545631${" ".repeat(30)}x`]) {
      expect(isValidOrderPhone(p), p).toBe(false);
    }
  });

  it("accepts keys exactly as /api/upload-url builds them and http(s) links", () => {
    expect(isOrderUploadKey(key)).toBe(true);
    expect(isOrderUploadKey(buildUploadKey("uploads", sanitizeUploadFileName(`${"a".repeat(300)}.pdf`), Date.now(), "a_B-c9Z0"))).toBe(true);
    expect(isGuestFileUrl("https://drive.google.com/drive/folders/1H4IxdTWUJLXHDGL64RnJKEpVkPW3n8m-?usp=sharing")).toBe(true);
    expect(isGuestFileUrl("http://canva.link/jwrtceix84thtgl")).toBe(true);
    expect(guest()).toEqual([]);
  });

  it("refuses other schemes, other prefixes and hand-made keys", () => {
    for (const u of [
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:x",
      "chrome://external-file/a.pdf",
      "ftp://x.md/a.pdf",
      "catalog/mugs/123-abcdefgh-a.png",
      "uploads/integration-test-key",
      "uploads/123-abcdefgh-../catalog/x.png",
      "uploads/1778657608040-zAnrGJal-a\\b.pdf",
      "raport final",
      "/etc/passwd",
      `https://x.md/${"a".repeat(2040)}`,
    ]) {
      expect(isGuestFileUrl(u), u).toBe(false);
    }
    expect(guest({}, { fileUrl: "javascript:alert(1)" })).toEqual(["files.0.fileUrl"]);
  });

  it("caps paper copies at 10 000 and stock products at 1 000 pieces", () => {
    expect(guest({}, { copies: GUEST_MAX_COPIES })).toEqual([]);
    expect(guest({}, { copies: GUEST_MAX_COPIES + 1 })).toEqual(["files.0.copies"]);
    expect(guest({}, { copies: 2.5 })).toEqual(["files.0.copies"]);
    const mug = { productType: "mug", mugOther: true };
    expect(guest(mug, { copies: GUEST_PRODUCT_MAX_QUANTITY })).toEqual([]);
    expect(guest(mug, { copies: 100_000 })).toEqual(["files.0.copies"]);
    const twoFiles = guestOrderFieldIssues(
      createOrderSchema.parse({
        phone: "079545631",
        productType: "pen",
        penOther: true,
        files: [
          { ...validFile, fileUrl: key, copies: 600 },
          { ...validFile, fileUrl: key, copies: 600 },
        ],
      }),
    );
    expect(twoFiles).toEqual(["files"]);
  });

  it("checks phone and layout photo keys", () => {
    expect(guest({ phone: "Ольга Басараб" })).toEqual(["phone"]);
    const layout = {
      templateId: "t",
      text: "",
      fontFamily: "Inter",
      textColor: "#000000",
      backgroundColor: "#ffffff",
      photoUrls: [key, "https://evil.example/x.png"],
      photoSettings: [],
    };
    expect(guest({ productType: "mug", mugOther: true, mugLayoutData: layout })).toEqual(["mugLayoutData.photoUrls.1"]);
  });

  it("zodIssuePaths returns field paths only", () => {
    const r = createOrderSchema.safeParse({ phone: "079545631", files: [{ ...validFile, copies: "x", color: "red" }] });
    if (r.success) throw new Error("expected failure");
    expect(zodIssuePaths(r.error)).toEqual(["files.0.copies", "files.0.color"]);
  });
});

describe("large format «Резка по контуру» and «Пакет файлов»", () => {
  const MAT = "11111111-1111-4111-8111-111111111111";
  const lfLine = (over: Record<string, unknown> = {}) => ({
    productType: "large_format_print",
    materialFamilyKey: "ORACAL MATT",
    printWidthCm: 10,
    printHeightCm: 3.5,
    quantity: 1,
    customerType: "retail",
    files: [{ fileName: "a.png", fileUrl: "uploads/a.png", copies: 1, color: "color", paperType: "large_format" }],
    ...over,
  });
  const order = (line: Record<string, unknown>) => ({ phone: "+37379123456", lines: [line] });
  const cut = { enabled: true, shape: "rounded", radiusMm: 3, outline: false } as const;
  const batchFiles = (n: number, copies = 1) =>
    Array.from({ length: n }, (_, i) => ({
      fileName: `${i + 1}.png`,
      fileUrl: `uploads/${i + 1}.png`,
      copies,
      color: "color",
      paperType: "large_format",
    }));

  it("accepts a contour cut on ORACAL MATT / GLOSS families", () => {
    expect(createAdminOrderSchema.safeParse(order(lfLine({ contourCut: cut }))).success).toBe(true);
    expect(
      createAdminOrderSchema.safeParse(
        order(lfLine({ materialFamilyKey: "ORACAL GLOSS", contourCut: { enabled: true, shape: "traced", outline: true } })),
      ).success,
    ).toBe(true);
    expect(
      createAdminOrderSchema.safeParse(order(lfLine({ materialFamilyKey: undefined, largeFormatMaterialId: MAT, contourCut: cut })))
        .success,
    ).toBe(true);
  });

  it("rejects a contour cut on another family or product", () => {
    const r = createAdminOrderSchema.safeParse(order(lfLine({ materialFamilyKey: "BANNER FRONTLIT", contourCut: cut })));
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain("lf_contour_cut_family");
    const paper = createAdminOrderSchema.safeParse(
      order({ productType: "paper_print", contourCut: cut, files: [validFile] }),
    );
    expect(JSON.stringify(paper.error?.issues)).toContain("lf_contour_cut_lf_only");
  });

  it("rounded without a radius takes the default (R3); shape and inset 0…5 mm are checked", () => {
    expect(
      createAdminOrderSchema.safeParse(order(lfLine({ contourCut: { enabled: true, shape: "rounded", outline: false } }))).success,
    ).toBe(true);
    expect(createAdminOrderSchema.safeParse(order(lfLine({ contourCut: { ...cut, insetMm: 5 } }))).success).toBe(true);
    expect(createAdminOrderSchema.safeParse(order(lfLine({ contourCut: { ...cut, insetMm: 5.1 } }))).success).toBe(false);
    expect(createAdminOrderSchema.safeParse(order(lfLine({ contourCut: { ...cut, insetMm: -0.1 } }))).success).toBe(false);
    expect(
      createAdminOrderSchema.safeParse(order(lfLine({ contourCut: { enabled: true, shape: "star", outline: false } }))).success,
    ).toBe(false);
    expect(
      createAdminOrderSchema.safeParse(order(lfLine({ contourCut: { enabled: false, shape: "rect", outline: false } }))).success,
    ).toBe(false);
  });

  it("accepts a file batch: quantity = files, one copy each", () => {
    expect(
      createAdminOrderSchema.safeParse(order(lfLine({ lfFileBatch: true, quantity: 300, files: batchFiles(300) }))).success,
    ).toBe(true);
  });

  it("rejects a batch with a wrong quantity, copies > 1, non-LF or too many files", () => {
    const wrongQty = createAdminOrderSchema.safeParse(order(lfLine({ lfFileBatch: true, quantity: 5, files: batchFiles(4) })));
    expect(JSON.stringify(wrongQty.error?.issues)).toContain("lf_file_batch_quantity");
    const copies = createAdminOrderSchema.safeParse(order(lfLine({ lfFileBatch: true, quantity: 2, files: batchFiles(2, 2) })));
    expect(JSON.stringify(copies.error?.issues)).toContain("lf_file_batch_copies");
    const paper = createAdminOrderSchema.safeParse(order({ productType: "paper_print", lfFileBatch: true, files: [validFile] }));
    expect(JSON.stringify(paper.error?.issues)).toContain("lf_file_batch_lf_only");
    const tooMany = createAdminOrderSchema.safeParse(order(lfLine({ lfFileBatch: true, quantity: 2001, files: batchFiles(2001) })));
    expect(JSON.stringify(tooMany.error?.issues)).toContain("lf_file_batch_too_many");
  });

  it("cut lines skip the 500-piece roll-pack cap, up to 2000", () => {
    const big = (q: number, over: Record<string, unknown> = {}) =>
      createAdminOrderSchema.safeParse(order(lfLine({ lfFileBatch: true, quantity: q, files: batchFiles(q), ...over })));
    expect(JSON.stringify(big(501).error?.issues)).toContain("lf_quantity_pack_cap");
    expect(big(501, { contourCut: cut }).success).toBe(true);
    expect(big(2000, { contourCut: cut }).success).toBe(true);
    const plain = createAdminOrderSchema.safeParse(order(lfLine({ quantity: 2001, contourCut: cut })));
    expect(JSON.stringify(plain.error?.issues)).toContain("lf_quantity_pack_cap");
  });

  it("checks contour cut on update lines too", () => {
    const r = updateAdminOrderSchema.safeParse({
      phone: "+37379123456",
      lines: [{ productType: "paper_print", contourCut: cut, files: [validFile] }],
    });
    expect(JSON.stringify(r.error?.issues)).toContain("lf_contour_cut_lf_only");
  });

  it("rejects an inset that leaves no cut line and stickers under 5 mm a side", () => {
    // 10 × 3.5 cm with inset 5 mm is fine; 0.8 cm wide with inset 4 mm leaves nothing.
    const inset = createAdminOrderSchema.safeParse(order(lfLine({ printWidthCm: 0.8, contourCut: { ...cut, insetMm: 4 } })));
    expect(JSON.stringify(inset.error?.issues)).toContain("lf_contour_cut_inset_too_large");
    const small = createAdminOrderSchema.safeParse(order(lfLine({ printWidthCm: 0.4, contourCut: cut })));
    expect(JSON.stringify(small.error?.issues)).toContain("lf_contour_cut_too_small");
    // A plain line of that size is not a cut problem.
    expect(createAdminOrderSchema.safeParse(order(lfLine({ printWidthCm: 0.4 }))).success).toBe(true);
    const upd = updateAdminOrderSchema.safeParse({
      phone: "+37379123456",
      lines: [{ ...lfLine({ printWidthCm: 0.8, contourCut: { ...cut, insetMm: 4 } }) }],
    });
    expect(JSON.stringify(upd.error?.issues)).toContain("lf_contour_cut_inset_too_large");
  });

  it("dealer cabinet create / edit accept «Резка по контуру» (same checks), not «Пакет файлов»", () => {
    const dealerLine: Record<string, unknown> = lfLine({ contourCut: cut });
    delete dealerLine.customerType;
    const created = dealerWizardOrderSchema.safeParse({ lines: [dealerLine] });
    expect(created.success).toBe(true);
    expect(created.data?.lines[0]?.contourCut).toEqual(cut);
    const edited = dealerOrderUpdateSchema.safeParse({ lines: [dealerLine] });
    expect(edited.success).toBe(true);
    expect(edited.data?.lines[0]?.contourCut).toEqual(cut);
    // `null` turns a stored cut off on edit.
    expect(dealerOrderUpdateSchema.safeParse({ lines: [{ ...dealerLine, contourCut: null }] }).data?.lines[0]?.contourCut).toBeNull();
    // Same rules as staff: ORACAL MATT / GLOSS only, a piece big enough to cut.
    const banner = dealerWizardOrderSchema.safeParse({ lines: [{ ...dealerLine, materialFamilyKey: "BANNER FRONTLIT" }] });
    expect(JSON.stringify(banner.error?.issues)).toContain("lf_contour_cut_family");
    const small = dealerWizardOrderSchema.safeParse({ lines: [{ ...dealerLine, printWidthCm: 0.4 }] });
    expect(JSON.stringify(small.error?.issues)).toContain("lf_contour_cut_too_small");
    // «Пакет файлов» stays staff-only: the key is dropped.
    const batch = dealerWizardOrderSchema.safeParse({ lines: [{ ...dealerLine, lfFileBatch: true }] });
    expect(batch.data?.lines[0]).not.toHaveProperty("lfFileBatch");
  });

  it("staff create takes «Срочно» (dealer urgency) as a flag only", () => {
    expect(createAdminOrderSchema.safeParse({ ...order(lfLine()), urgent: true }).data?.urgent).toBe(true);
    expect(createAdminOrderSchema.safeParse({ ...order(lfLine()), urgent: "yes" }).success).toBe(false);
  });

  it("update lines take a material family key (as create), not both with a roll", () => {
    const fam = updateAdminOrderSchema.safeParse({ phone: "+37379123456", lines: [lfLine({ contourCut: cut })] });
    expect(fam.success).toBe(true);
    expect(fam.data?.lines[0]?.materialFamilyKey).toBe("ORACAL MATT");
    const both = updateAdminOrderSchema.safeParse({ phone: "+37379123456", lines: [lfLine({ largeFormatMaterialId: MAT })] });
    expect(JSON.stringify(both.error?.issues)).toContain("lf_material_and_family_conflict");
  });
});

describe("«Другое изделие» (custom_item) lines", () => {
  const dealerLine = (over: Record<string, unknown> = {}) => ({
    productType: "custom_item",
    quantity: 5,
    customItem: { name: "Подушка 40×40", comment: "белая" },
    files: [],
    ...over,
  });

  it("dealer wizard: name + quantity, no file needed", () => {
    expect(dealerWizardOrderSchema.safeParse({ lines: [dealerLine()] }).success).toBe(true);
  });

  it("needs a name and a quantity, and is never part of a set", () => {
    expect(dealerWizardOrderSchema.safeParse({ lines: [dealerLine({ customItem: undefined })] }).success).toBe(false);
    expect(dealerWizardOrderSchema.safeParse({ lines: [dealerLine({ customItem: { name: "  " } })] }).success).toBe(false);
    expect(dealerWizardOrderSchema.safeParse({ lines: [dealerLine({ quantity: undefined })] }).success).toBe(false);
  });

  it("guest uploads and the retail cabinet cannot send it", () => {
    expect(
      createOrderSchema.safeParse({
        productType: "custom_item",
        files: [{ fileName: "a.pdf", fileUrl: "uploads/a.pdf", copies: 1, color: "color" }],
      }).success,
    ).toBe(false);
  });
});

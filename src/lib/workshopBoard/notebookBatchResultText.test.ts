import { describe, expect, it } from "vitest";
import { ru } from "@/lib/i18n/ru";
import { notebookBatchResultText } from "./notebookBatchResultText";
import type { BatchRunResult } from "./runNotebookSectionBatch";

function result(over: Partial<BatchRunResult>): BatchRunResult {
  return {
    batchesGenerated: 0,
    batchesFailed: 0,
    totalTiles: 0,
    fetchFailures: 0,
    statusesUpdated: 0,
    statusesFailed: 0,
    uploadFailures: 0,
    leftOut: [],
    tileNotices: [],
    ...over,
  };
}

describe("notebook «Собрать» result text (QA 2026-12-17)", () => {
  const copy = ru.workshopBoard;

  it("history save failed: never says «сохранён в историю», asks to keep the file like the mug modal", () => {
    const text = notebookBatchResultText(result({ batchesGenerated: 1, statusesUpdated: 2, uploadFailures: 1 }), copy);
    expect(text.done).toEqual(["1 PNG скачан", "2 заказа переведено в «В печати»"]);
    expect(text.done.join(" ")).not.toMatch(/истори/);
    expect(text.warnings).toEqual([
      "В историю не сохранён (ошибка загрузки): 1 PNG. Сохраните скачанный файл у себя",
    ]);
  });

  it("all saved: the download and the history are two facts", () => {
    const text = notebookBatchResultText(result({ batchesGenerated: 3, statusesUpdated: 5 }), copy);
    expect(text.done).toEqual(["3 PNG скачано", "Сохранено в историю: 3 PNG", "5 заказов переведено в «В печати»"]);
    expect(text.warnings).toEqual([]);
  });

  it("5 files failed to download + 1 layout not built are counted apart, not «ошибок сборки: 6»", () => {
    const text = notebookBatchResultText(result({ fetchFailures: 5, batchesFailed: 1 }), copy);
    expect(text.warnings).toEqual(["Не загрузилось файлов: 5", "Не собрано макетов: 1"]);
    expect(text.warnings.join(" ")).not.toMatch(/6/);
  });

  it("names a PDF cover left out of the PNGs, and the covers to check, by order and file", () => {
    const text = notebookBatchResultText(
      result({
        batchesGenerated: 1,
        statusesUpdated: 1,
        leftOut: [{ orderNumber: 1201, orderLineId: "l1", fileName: "cover.pdf", reason: "pdf" }],
        tileNotices: [
          { orderNumber: 1202, fileName: "a.png", copies: 2, warnings: [{ kind: "turned" }, { kind: "low_resolution", dpi: 150 }] },
          { orderNumber: 1203, fileName: "b.jpg", copies: 1, warnings: [{ kind: "fitted", marginMm: 5.4 }] },
        ],
      }),
      copy,
    );
    expect(text.warnings).toEqual([
      "#1201 · cover.pdf: PDF не раскладывается в PNG — строка осталась в очереди. Сохраните обложку как PNG или JPG",
      "#1202 · a.png ×2: лежала боком — повёрнута на 90° · низкое разрешение: 150 dpi — может выйти нечётко",
      "#1203 · b.jpg: пропорции не как в заказе — вписана целиком, поля по 5,4 мм",
    ]);
  });

  it("says why a line waits: the only cover of the run, a layout that did not build", () => {
    const text = notebookBatchResultText(
      result({
        batchesFailed: 1,
        leftOut: [
          { orderNumber: 1301, orderLineId: "l1", fileName: "a.png", reason: "alone" },
          { orderNumber: 1302, orderLineId: "l2", fileName: "b.png", reason: "compose" },
        ],
      }),
      copy,
    );
    expect(text.warnings).toEqual([
      "Не собрано макетов: 1",
      "#1301 · a.png: единственная обложка для печати, а в общий макет нужно минимум 2 — строка осталась в очереди. Соберите её вместе со следующими блокнотами",
      "#1302 · b.png: макет с этой обложкой не собрался — строка осталась в очереди. Попробуйте собрать ещё раз",
    ]);
  });

  it("partial history failure keeps the saved count right", () => {
    const text = notebookBatchResultText(result({ batchesGenerated: 4, uploadFailures: 2, statusesFailed: 1 }), copy);
    expect(text.done).toContain("Сохранено в историю: 2 PNG");
    expect(text.warnings).toEqual([
      "Статусов не обновлено: 1",
      "В историю не сохранены (ошибка загрузки): 2 PNG. Сохраните скачанные файлы у себя",
    ]);
  });
});

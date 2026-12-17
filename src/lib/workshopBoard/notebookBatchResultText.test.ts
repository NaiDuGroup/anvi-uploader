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

  it("partial history failure keeps the saved count right", () => {
    const text = notebookBatchResultText(result({ batchesGenerated: 4, uploadFailures: 2, statusesFailed: 1 }), copy);
    expect(text.done).toContain("Сохранено в историю: 2 PNG");
    expect(text.warnings).toEqual([
      "Статусов не обновлено: 1",
      "В историю не сохранены (ошибка загрузки): 2 PNG. Сохраните скачанные файлы у себя",
    ]);
  });
});

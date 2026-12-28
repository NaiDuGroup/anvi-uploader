"use client";

/**
 * Client wrapper for `/admin/workshop-batches`. Renders the two batch layout
 * tools (notebook + pen) inside separate tabs so the workshop operator only
 * sees one workflow at a time. Both tabs are kept mounted (toggled via
 * `hidden` rather than unmounted) so that any files a user has already
 * dropped into one tool survive a tab switch. Each tab has its own 6-month
 * shared history rail; a per-kind refresh key is bumped on every successful
 * upload so the history rail re-fetches without a full page reload.
 */

import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowLeft, BookOpen, BookOpenText, Coffee, Eraser, Layers, Mouse, Package, Pencil, Puzzle, Square, TreePine } from "lucide-react";
import { printCleanDict } from "@/lib/i18n/printClean";
import { exactSheetDict, puzzlesDict } from "@/lib/i18n/puzzles";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { cn } from "@/lib/utils";
import { WorkshopBatchHistoryList } from "./WorkshopBatchHistoryList";

// All tools use HTMLCanvas + createImageBitmap; SSR would just crash them.
const NotebookBatchLayoutTool = dynamic(
  () =>
    import("./NotebookBatchLayoutTool").then((m) => m.NotebookBatchLayoutTool),
  { ssr: false },
);
const PenBatchLayoutTool = dynamic(
  () => import("./PenBatchLayoutTool").then((m) => m.PenBatchLayoutTool),
  { ssr: false },
);
const FreepackBatchLayoutTool = dynamic(
  () =>
    import("./FreepackBatchLayoutTool").then((m) => m.FreepackBatchLayoutTool),
  { ssr: false },
);
const MugSheetLayoutTool = dynamic(
  () => import("./MugSheetLayoutTool").then((m) => m.MugSheetLayoutTool),
  { ssr: false },
);
const BookletA5LayoutTool = dynamic(
  () => import("./BookletA5LayoutTool").then((m) => m.BookletA5LayoutTool),
  { ssr: false },
);

const PrintCleanTool = dynamic(
  () => import("./PrintCleanTool").then((m) => m.PrintCleanTool),
  { ssr: false },
);

type Tab = "notebook" | "pen" | "freepack" | "mug" | "booklet" | "pillow" | "puzzle" | "xmas_ball" | "mouse_pad" | "print_clean";

const TAB_ORDER: readonly Tab[] = ["notebook", "pen", "freepack", "mug", "booklet", "pillow", "puzzle", "xmas_ball", "mouse_pad", "print_clean"];

const TAB_ACCENT: Record<
  Tab,
  {
    icon: typeof BookOpen;
    active: string;
  }
> = {
  notebook: {
    icon: BookOpen,
    active: "border-emerald-500 bg-emerald-50 text-emerald-900",
  },
  pen: {
    icon: Pencil,
    active: "border-pink-500 bg-pink-50 text-pink-900",
  },
  freepack: {
    icon: Package,
    active: "border-indigo-500 bg-indigo-50 text-indigo-900",
  },
  mug: {
    icon: Coffee,
    active: "border-amber-500 bg-amber-50 text-amber-900",
  },
  booklet: {
    icon: BookOpenText,
    active: "border-sky-500 bg-sky-50 text-sky-900",
  },
  pillow: {
    icon: Square,
    active: "border-orange-500 bg-orange-50 text-orange-900",
  },
  puzzle: {
    icon: Puzzle,
    active: "border-teal-500 bg-teal-50 text-teal-900",
  },
  xmas_ball: {
    icon: TreePine,
    active: "border-red-500 bg-red-50 text-red-900",
  },
  mouse_pad: {
    icon: Mouse,
    active: "border-violet-500 bg-violet-50 text-violet-900",
  },
  print_clean: {
    icon: Eraser,
    active: "border-fuchsia-500 bg-fuchsia-50 text-fuchsia-900",
  },
};

export default function WorkshopBatchesClient() {
  const { t, locale } = useLanguageStore();
  const s = t.workshopBatches;
  const puzzleText = puzzlesDict(locale).sheets;
  const ballText = exactSheetDict("xmas_ball", locale).sheets;
  const padText = exactSheetDict("mouse_pad", locale).sheets;

  const [activeTab, setActiveTab] = useState<Tab>("notebook");

  // Bumped after each successful upload; propagated into the corresponding
  // history rail as `refreshKey` to trigger a re-fetch.
  const [notebookRefresh, setNotebookRefresh] = useState(0);
  const [penRefresh, setPenRefresh] = useState(0);
  const [freepackRefresh, setFreepackRefresh] = useState(0);
  const [mugRefresh, setMugRefresh] = useState(0);
  const [bookletRefresh, setBookletRefresh] = useState(0);

  const tabLabels: Record<Tab, string> = {
    notebook: s.tabNotebook,
    pen: s.tabPen,
    freepack: s.tabFreepack,
    mug: s.tabMug,
    booklet: s.tabBooklet,
    pillow: t.pillows.sheets.historyTab,
    puzzle: puzzleText.historyTab,
    xmas_ball: ballText.historyTab,
    mouse_pad: padText.historyTab,
    print_clean: printCleanDict(locale).toolTab,
  };

  return (
    <main className="mx-auto max-w-[1600px] px-4 py-6">
      <Link
        href="/admin/workshop-board"
        className="mb-3 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {t.workshopBoard.navLink}
      </Link>
      <header className="mb-5 flex items-start gap-3">
        <Layers className="mt-0.5 h-6 w-6 shrink-0 text-gray-500" aria-hidden />
        <div>
          <h1 className="text-xl font-bold tracking-tight text-gray-900">
            {s.pageTitle}
          </h1>
          <p className="mt-1 max-w-[70ch] text-sm text-gray-600">
            {s.pageSubtitle}
          </p>
        </div>
      </header>

      {/* Tab strip */}
      <div
        role="tablist"
        aria-label={s.pageTitle}
        className="mb-5 flex flex-wrap items-center gap-2 border-b border-gray-200"
      >
        {TAB_ORDER.map((tab) => {
          const Icon = TAB_ACCENT[tab].icon;
          const isActive = activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`workshop-batches-panel-${tab}`}
              id={`workshop-batches-tab-${tab}`}
              onClick={() => setActiveTab(tab)}
              className={cn(
                "-mb-px inline-flex items-center gap-2 rounded-t-lg border-b-2 px-4 py-2 text-sm font-medium transition-colors",
                isActive
                  ? TAB_ACCENT[tab].active
                  : "border-transparent text-gray-500 hover:text-gray-800",
              )}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden />
              {tabLabels[tab]}
            </button>
          );
        })}
      </div>

      {/* Notebook panel */}
      <section
        role="tabpanel"
        id="workshop-batches-panel-notebook"
        aria-labelledby="workshop-batches-tab-notebook"
        hidden={activeTab !== "notebook"}
      >
        <NotebookBatchLayoutTool
          defaultOpen
          onSaved={() => setNotebookRefresh((n) => n + 1)}
        />
        <WorkshopBatchHistoryList
          kind="notebook"
          refreshKey={notebookRefresh}
        />
      </section>

      {/* Pen panel */}
      <section
        role="tabpanel"
        id="workshop-batches-panel-pen"
        aria-labelledby="workshop-batches-tab-pen"
        hidden={activeTab !== "pen"}
      >
        <PenBatchLayoutTool
          defaultOpen
          onSaved={() => setPenRefresh((n) => n + 1)}
        />
        <WorkshopBatchHistoryList kind="pen" refreshKey={penRefresh} />
      </section>

      {/* Freepack panel */}
      <section
        role="tabpanel"
        id="workshop-batches-panel-freepack"
        aria-labelledby="workshop-batches-tab-freepack"
        hidden={activeTab !== "freepack"}
      >
        <FreepackBatchLayoutTool
          defaultOpen
          onSaved={() => setFreepackRefresh((n) => n + 1)}
        />
        <WorkshopBatchHistoryList
          kind="freepack"
          refreshKey={freepackRefresh}
        />
      </section>

      {/* Mug panel */}
      <section
        role="tabpanel"
        id="workshop-batches-panel-mug"
        aria-labelledby="workshop-batches-tab-mug"
        hidden={activeTab !== "mug"}
      >
        <MugSheetLayoutTool
          defaultOpen
          onSaved={() => setMugRefresh((n) => n + 1)}
        />
        <WorkshopBatchHistoryList kind="mug" refreshKey={mugRefresh} />
      </section>

      {/* A5 spiral booklet panel */}
      <section
        role="tabpanel"
        id="workshop-batches-panel-booklet"
        aria-labelledby="workshop-batches-tab-booklet"
        hidden={activeTab !== "booklet"}
      >
        <BookletA5LayoutTool
          defaultOpen
          onSaved={() => setBookletRefresh((n) => n + 1)}
        />
        <WorkshopBatchHistoryList kind="booklet" refreshKey={bookletRefresh} />
      </section>

      {/* Pillow panel: the A3 sheets are assembled on the workshop board, here is their history */}
      <section
        role="tabpanel"
        id="workshop-batches-panel-pillow"
        aria-labelledby="workshop-batches-tab-pillow"
        hidden={activeTab !== "pillow"}
      >
        <p className="mb-4 max-w-[70ch] text-sm text-gray-600">{t.pillows.sheets.historyHint}</p>
        <WorkshopBatchHistoryList kind="pillow" refreshKey={0} />
      </section>

      {/* Puzzle panel: the sheets are assembled on the workshop board, here is their history */}
      <section
        role="tabpanel"
        id="workshop-batches-panel-puzzle"
        aria-labelledby="workshop-batches-tab-puzzle"
        hidden={activeTab !== "puzzle"}
      >
        <p className="mb-4 max-w-[70ch] text-sm text-gray-600">{puzzleText.historyHint}</p>
        <WorkshopBatchHistoryList kind="puzzle" refreshKey={0} />
      </section>

      {/* Christmas ball panel: the A4 sheets are assembled on the workshop board, here is their history */}
      <section
        role="tabpanel"
        id="workshop-batches-panel-xmas_ball"
        aria-labelledby="workshop-batches-tab-xmas_ball"
        hidden={activeTab !== "xmas_ball"}
      >
        <p className="mb-4 max-w-[70ch] text-sm text-gray-600">{ballText.historyHint}</p>
        <WorkshopBatchHistoryList kind="xmas_ball" refreshKey={0} />
      </section>

      {/* Mouse pad panel: the sheets are assembled on the workshop board, here is their history */}
      <section
        role="tabpanel"
        id="workshop-batches-panel-mouse_pad"
        aria-labelledby="workshop-batches-tab-mouse_pad"
        hidden={activeTab !== "mouse_pad"}
      >
        <p className="mb-4 max-w-[70ch] text-sm text-gray-600">{padText.historyHint}</p>
        <WorkshopBatchHistoryList kind="mouse_pad" refreshKey={0} />
      </section>

      {/* Clean a transparent file from an e-mail: no history, nothing is stored */}
      <section
        role="tabpanel"
        id="workshop-batches-panel-print_clean"
        aria-labelledby="workshop-batches-tab-print_clean"
        hidden={activeTab !== "print_clean"}
      >
        <PrintCleanTool />
      </section>
    </main>
  );
}

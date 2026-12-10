import type { AnnouncementsDictionary } from "./types";

export const announcementsEn: AnnouncementsDictionary = {
  menuLabel: "What's new",
  menuUnread: "Something new",
  listTitle: "What's new",
  listEmpty: "Nothing new yet.",
  newBadge: "New",
  dismiss: "Got it",
  close: "Close",
  dateLocale: "en-GB",
  items: {
    "library-2026-11": {
      title: "New: Design library",
      listTitle: "Design library",
      intro: "Regular clients' designs can now be kept and reused.",
      steps: {
        save: "In an order, press «To library» next to a file — the design is saved.",
        insert: "In a new order, press «Add from library» and pick the saved design.",
        repeat: "«Repeat order» fills in the client, items and files for you.",
      },
      note: "Order files are deleted after 6 months; files in the library are kept for good.",
      action: "Open library",
    },
    "file-retention-2026-12": {
      title: "New: order files are kept for 6 months",
      listTitle: "Files are kept for 6 months",
      intro: "Order files used to be deleted after 7 days. Now they are kept for 6 months (180 days).",
      steps: {
        orders:
          "Client files in orders (admin, cabinet, anvi.md website) are kept for 6 months after upload. You can open an order up to half a year old and download its files.",
        clients: "Clients see this too: the order form and the privacy policy now say «6 months».",
        library:
          "Need it longer — press «To library»: designs there are kept for good. Photos in the Design studio are now kept for good too.",
        layouts:
          "Print layouts (sheet PDFs) are still deleted after 30 days — the «Download layout» button builds them again.",
        board: "The workshop board pauses updates if nobody touches the mouse for 20 minutes — move the mouse and it updates right away.",
      },
      note: "Files deleted before 10 December can't be restored.",
      action: "Open library",
    },
  },
};

import type { PhotoLabDictionary } from "./types";

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const photos = (n: number) => count(n, "photo", "photos");
const orders = (n: number) => count(n, "order", "orders");

export const photoLabEn: PhotoLabDictionary = {
  replaceHint: "The photo has not left for the lab yet. Size, paper, quantity and price stay. The old file goes to the archive.",
  replaceDone: "Photo replaced. The lab will get the new one.",
  replaceSent: "The photo has already been sent to the lab and cannot be replaced here.",
  replacePhotoOnly: "The lab needs a photo: JPG, PNG, HEIC or a one-page TIFF.",
  nav: "Photo lab",
  waiting: "Waiting for the lab",
  place: { workshop: "Workshop", lab: "Lab", studio: "Studio" },
  notHanded: "not handed over",
  queued: "waiting to be sent",
  sending: "being sent",
  problem: "file problem",
  atLab: "printing",
  until: (day) => `by ${day}`,
  received: "received",
  studioOpen: "not done",
  studioDone: "done",
  workshopWaiting: "waiting",
  workshopPrinting: "printing",
  workshopDone: "done",
  workshopNotSent: "not handed over",
  photos,
  boardNote: (n) => `${photos(n)} more at the lab`,
  boardNoteTitle: "The lab prints these photos. The workshop has nothing to do with them.",

  startWork: "Start work",
  startWorkHint: "Workshop items go to the workshop, photos join the lab queue",
  makeAt: (place) => `Made at: ${place}`,
  markStudioDone: "Done in the studio",
  markStudioOpen: "Undo: not done yet",
  finishTitle: "Which paper?",
  finishText: "The order does not say glossy or matte. The lab needs to know.",
  glossy: "Glossy",
  matte: "Matte",
  linesAtLab: (l) => `The order is not ready: photos are not back from the lab (${l.join(", ")}). Mark them as received on the Photo lab page.`,

  filter: "Photo lab",
  filterAll: "Photo lab: all",
  filterNotHanded: "Photos not handed over",
  filterQueued: "Waiting to be sent",
  filterAtLab: "At the lab",
  filterWaiting: "Waiting only for the lab",

  title: "Photo lab",
  intro: "Photos printed by the lab. The e-mail leaves only when you press Send.",
  loadFailed: "The page could not be loaded",
  retryLoad: "Try again",
  queueTitle: "To send",
  queueEmpty: "Nothing to send. Photos appear here once their order is in work.",
  noEmail: "The lab's address is not set, nothing can be sent.",
  openSettings: "Open settings",
  cutoffNow: "The lab takes files until 17:10. Send now to have the photos tomorrow.",
  cutoffPassed: "Today's intake closed at 17:10. These photos go with the next shipment.",
  bannerNow: (o, p) => `Not sent to the lab: ${photos(p)}, ${orders(o)}. Files are taken until 17:10.`,
  open: "Open",
  selectOrder: (n) => `Send item ${n}`,
  selectAll: "Select all",
  byFormat: "By format",
  byOrder: "By order",
  ordersCount: orders,
  blockedTitle: "Cannot be sent",
  block: {
    no_files: "No files",
    unknown_format: "Unknown format",
    unknown_paper: "Paper not set: glossy or matte",
    external_link: "A link instead of a file",
    bad_copies: "Wrong number of copies",
    file_missing: "The file is not in storage",
    not_convertible: "The file does not open as a photo, no JPG can be made",
  },
  blockFix: "Replace the file in the order and the item joins the queue again.",
  chooseFinish: "Choose paper",
  toWorkshop: "Back to the workshop",
  total: "Total",
  send: (n) => `Send: ${photos(n)}`,
  confirmSendTitle: "Send to the lab?",
  confirmSendText: (p) => `${photos(p.photos)}, ${orders(p.orders)}. The e-mail with the archive link goes to ${p.email}.`,
  confirmSend: "Send",
  cancel: "Cancel",
  close: "Close",

  otherTitle: "Outside shipments",
  otherHint: "Photos not handed over yet, or sent to the lab by hand.",
  stateByHand: "At the lab, sent by hand",
  stateNotHanded: "Not handed over",
  stateIssue: "The order has a problem",
  toQueue: "To the queue",
  alreadyThere: "Already at the lab",
  receive: "Received",

  shipmentsTitle: "Shipments",
  shipmentsEmpty: "No shipments yet",
  building: "Building the archive",
  buildingHint: "The e-mail leaves by itself when the archive is ready. You can close the page.",
  failed: "Not sent",
  sentAt: (when, who) => `Sent ${when}, ${who}`,
  expected: "Expected",
  changeDate: "Change date",
  save: "Save",
  emailSent: (to) => `E-mail sent to ${to}`,
  emailLogged: (to) => `E-mail is not connected: the message to ${to} was only logged`,
  emailCopies: (l) => `Copy: ${l}`,
  emailFailed: "The e-mail did not leave",
  linkUntil: (day) => `The link works until ${day}`,
  linkExpired: "The link has expired",
  download: "Download the archive",
  resendEmail: "Send the e-mail again",
  retry: "Try again",
  receiveAll: "All received",
  receiveLine: "Received",
  requeue: "Send again",
  requeueHint: "The item joins the queue again and leaves with the next shipment",
  allReceived: "All received",
  filesInArchive: (n, size) => `${count(n, "file", "files")}, ${size}`,
  lineStatus: {
    SENT: "at the lab",
    RECEIVED: "received",
    PENDING: "being prepared",
    BLOCKED: "left out, file problem",
    RETURNED: "back in the queue",
    REQUEUED: "to be sent again",
  },
  warning: {
    changed: "The order was changed after sending. The lab has the old files.",
    deleted: "The item was deleted from the order after sending. Tell the lab.",
    order_trashed: "The order was deleted or cancelled after sending. Tell the lab.",
    issue: "The order has a problem marked.",
    requeued: "The item is in the queue again.",
  },
  failReason: (code) => {
    switch (code) {
      case "email_failed":
        return "The e-mail did not leave. The photos stay in the queue.";
      case "email_unknown":
        return "The connection broke while the e-mail was being sent. It may have left. Check with the lab, then try again.";
      case "no_email_settings":
        return "The lab's address is not set. The photos stay in the queue.";
      case "no_lines":
        return "Nothing to send: every item has a file problem.";
      case "too_slow":
        return "The archive was not ready in time. Send fewer orders at once.";
      case "too_big":
        return "The archive is too big. Send fewer orders at once.";
      default:
        return "The archive could not be made. The photos stay in the queue.";
    }
  },
  confirmReceiveTitle: "Photos received?",
  confirmReceiveText: (n) => `Marked as received: ${photos(n)}.`,
  confirmReady: (o) => `Become "Ready in studio": ${o}.`,
  confirmNotify: (o) => `The customer gets the "order ready" e-mail: ${o}.`,
  confirmStillWait: (o) => `Not ready yet, other items are open: ${o}.`,
  confirmReceive: "Received",
  error: (code) => {
    switch (code) {
      case "changed":
        return "The queue changed while the page was open. Check it and press again.";
      case "no_email_settings":
        return "The lab's address is not set.";
      case "nothing_to_send":
        return "Nothing to send.";
      case "lines_blocked":
        return "One of the items cannot be sent. Check the list.";
      case "archive_gone":
        return "The archive is no longer in storage. Send the items again.";
      case "email_failed":
        return "The e-mail did not leave. Try again.";
      case "price_required":
        return "Set the order price first.";
      case "line_started":
        return "Too late to change: the item is being printed.";
      case "nothing_to_hand_over":
        return "Everything is handed over already.";
      case "order_closed":
        return "The order is ready or delivered already.";
      case "wrong_state":
        return "The state has changed already. Reload the page.";
      default:
        return "It did not work. Try again.";
    }
  },

  settingsTitle: "Photo lab",
  settingsHint: "The e-mail with the archive link goes here. While the address is empty, photos cannot be sent.",
  settingsEmail: "Lab e-mail",
  settingsCopies: "E-mail copies",
  settingsCopiesHint: (n) => `Optional. Up to ${n} addresses, comma separated. The lab does not see them.`,
  settingsBadCopy: (v) => `Check the copy address: ${v}`,
  settingsTooManyCopies: (n) => `No more than ${n} copy addresses.`,
  settingsSubject: "E-mail subject",
  settingsSubjectHint: "The folder name is added to the subject, for example «Peciati 30.12».",
  settingsMessage: "E-mail text",
  settingsMessageHint: "The formats, counts and the link are added automatically.",
  settingsSaved: "Saved",
  settingsBadEmail: "Check the e-mail address.",

  historyPlace: (line, from, to) => `changed where item ${line} is made: ${from} → ${to}`,
  historyQueued: (line) => `put item ${line} in the lab queue again`,
  historySent: (line) => `sent item ${line} to the lab`,
  historySentByHand: (line) => `marked item ${line} as already at the lab`,
  historyReceived: (line) => `received item ${line} from the lab`,
  historyStudio: (line, done) => (done ? `marked item ${line} as done in the studio` : `put item ${line} back in work`),
};

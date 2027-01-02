import type { LabBlockCode } from "@/lib/photoLab/labFiles";
import type { LinePlace } from "@/lib/photoLab/linePlace";

/** «Лаборатория»: photos printed by an outside lab. Staff texts only: customers never read about the lab. */
export interface PhotoLabDictionary {
  /** «Заменить файл» on a photo that is not at the lab yet. */
  replaceHint: string;
  replaceDone: string;
  replaceSent: string;
  replacePhotoOnly: string;
  nav: string;
  /** Label over the order status when only the photos are missing. */
  waiting: string;
  /** «Цех» / «Лаборатория» / «Студия» in the parts line and the line badge. */
  place: Record<LinePlace, string>;
  notHanded: string;
  queued: string;
  sending: string;
  problem: string;
  atLab: string;
  /** «до 04.01» */
  until: (day: string) => string;
  received: string;
  studioOpen: string;
  studioDone: string;
  /** Workshop part in the parts line. */
  workshopWaiting: string;
  workshopPrinting: string;
  workshopDone: string;
  workshopNotSent: string;
  photos: (n: number) => string;
  /** Workshop board note. */
  boardNote: (n: number) => string;
  boardNoteTitle: string;

  startWork: string;
  startWorkHint: string;
  makeAt: (place: string) => string;
  markStudioDone: string;
  markStudioOpen: string;
  finishTitle: string;
  finishText: string;
  glossy: string;
  matte: string;
  linesAtLab: (lines: string[]) => string;

  filter: string;
  filterAll: string;
  filterNotHanded: string;
  filterQueued: string;
  filterAtLab: string;
  filterWaiting: string;

  title: string;
  intro: string;
  loadFailed: string;
  retryLoad: string;
  queueTitle: string;
  queueEmpty: string;
  noEmail: string;
  openSettings: string;
  cutoffNow: string;
  cutoffPassed: string;
  bannerNow: (orders: number, photos: number) => string;
  open: string;
  selectOrder: (n: string) => string;
  selectAll: string;
  byFormat: string;
  byOrder: string;
  ordersCount: (n: number) => string;
  blockedTitle: string;
  block: Record<LabBlockCode, string>;
  blockFix: string;
  chooseFinish: string;
  toWorkshop: string;
  total: string;
  send: (photos: number) => string;
  confirmSendTitle: string;
  confirmSendText: (p: { photos: number; orders: number; email: string }) => string;
  confirmSend: string;
  cancel: string;
  close: string;

  otherTitle: string;
  otherHint: string;
  stateByHand: string;
  stateNotHanded: string;
  stateIssue: string;
  toQueue: string;
  alreadyThere: string;
  receive: string;

  shipmentsTitle: string;
  shipmentsEmpty: string;
  building: string;
  buildingHint: string;
  failed: string;
  sentAt: (when: string, who: string) => string;
  expected: string;
  changeDate: string;
  save: string;
  emailSent: (to: string) => string;
  /** No provider on this server: the e-mail was only written to the log. */
  emailLogged: (to: string) => string;
  /** Who got a blind copy. */
  emailCopies: (list: string) => string;
  emailFailed: string;
  linkUntil: (day: string) => string;
  linkExpired: string;
  download: string;
  resendEmail: string;
  retry: string;
  receiveAll: string;
  receiveLine: string;
  requeue: string;
  requeueHint: string;
  allReceived: string;
  filesInArchive: (n: number, size: string) => string;
  lineStatus: { SENT: string; RECEIVED: string; PENDING: string; BLOCKED: string; RETURNED: string; REQUEUED: string };
  warning: { changed: string; deleted: string; order_trashed: string; issue: string; requeued: string };
  failReason: (code: string | null) => string;
  confirmReceiveTitle: string;
  confirmReceiveText: (n: number) => string;
  /** Orders that become ready with this press. */
  confirmReady: (orders: string) => string;
  confirmNotify: (orders: string) => string;
  confirmStillWait: (orders: string) => string;
  confirmReceive: string;
  error: (code: string | null) => string;

  settingsTitle: string;
  settingsHint: string;
  settingsEmail: string;
  settingsCopies: string;
  settingsCopiesHint: (max: number) => string;
  settingsBadCopy: (value: string) => string;
  settingsTooManyCopies: (max: number) => string;
  settingsSubject: string;
  settingsSubjectHint: string;
  settingsMessage: string;
  settingsMessageHint: string;
  settingsSaved: string;
  settingsBadEmail: string;

  historyPlace: (line: string, from: string, to: string) => string;
  historyQueued: (line: string) => string;
  historySent: (line: string) => string;
  historySentByHand: (line: string) => string;
  historyReceived: (line: string) => string;
  historyStudio: (line: string, done: boolean) => string;
}

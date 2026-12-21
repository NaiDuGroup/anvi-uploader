import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/discussions/preparePhoto", () => ({
  preparePhoto: async (file: File) => ({ file, width: 10, height: 10 }),
}));

import { inboxRu } from "@/lib/i18n/inbox/ru";
import { isTooLong } from "@/lib/comments/composerDrafts";
import { DISCUSSION_PHOTOS_PER_MESSAGE, PENDING_PHOTO_MAX_AGE_MS } from "@/lib/discussions/photos";
import {
  beginSend,
  bindDiscussionsTo,
  draftPhotoActions,
  endSend,
  logoutWithDrafts,
  moveDraftToComments,
  readDraft,
  updateDraft,
  useDiscussions,
} from "./useDiscussions";

const ORDER = "order-1";
let discarded: string[] = [];
let finishUploads: (() => void)[] = [];
let holdUploads = false;
let keys = 0;

class FakeXhr {
  status = 200;
  upload: { onprogress?: unknown } = {};
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  open() {}
  setRequestHeader() {}
  send() {
    const done = () => this.onload?.();
    if (holdUploads) finishUploads.push(done);
    else queueMicrotask(done);
  }
}

const photo = (name: string) => new File([new Uint8Array(4)], name, { type: "image/png" });
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  discarded = [];
  finishUploads = [];
  holdUploads = false;
  useDiscussions.setState({ drafts: {}, ownerId: "me", target: null });
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as { key?: string; channel?: string };
      if (url.endsWith("/discard")) {
        discarded.push(body.key!);
        return new Response("{}");
      }
      return Response.json({ uploadUrl: "http://r2", key: `${body.channel}-${++keys}`, contentType: "image/png" });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("unsent messages in the store", () => {
  it("one per order and conversation; an emptied one leaves nothing behind", () => {
    updateDraft(ORDER, "comments", (d) => ({ ...d, text: "внутри", lineId: "l1" }));
    updateDraft(ORDER, "client", (d) => ({ ...d, text: "клиенту" }));
    updateDraft("order-2", "comments", (d) => ({ ...d, text: "другой" }));
    expect(readDraft(ORDER, "comments")).toMatchObject({ text: "внутри", lineId: "l1" });
    expect(readDraft(ORDER, "client").text).toBe("клиенту");
    updateDraft(ORDER, "client", (d) => ({ ...d, text: "" }));
    expect(Object.keys(useDiscussions.getState().drafts)).toEqual([`${ORDER}|comments`, "order-2|comments"]);
  });

  it("an upload goes on without its panel and is kept with the draft", async () => {
    holdUploads = true;
    draftPhotoActions(ORDER, "comments").addFiles([photo("a.png")], inboxRu);
    await settle();
    expect(readDraft(ORDER, "comments").photos[0].status).toBe("uploading");
    finishUploads.forEach((f) => f());
    await settle();
    expect(readDraft(ORDER, "comments").photos[0]).toMatchObject({ status: "done", fileName: "a.png" });
    expect(discarded).toEqual([]);
  });

  it("a removed photo is deleted on the server, also one still uploading", async () => {
    const actions = draftPhotoActions(ORDER, "comments");
    actions.addFiles([photo("a.png")], inboxRu);
    await settle();
    const done = readDraft(ORDER, "comments").photos[0];
    actions.remove(done.localId);
    expect(discarded).toEqual([done.key]);
    holdUploads = true;
    actions.addFiles([photo("b.png")], inboxRu);
    await settle();
    actions.remove(readDraft(ORDER, "comments").photos[0].localId);
    finishUploads.forEach((f) => f());
    await settle();
    expect(discarded).toHaveLength(2);
    expect(useDiscussions.getState().drafts).toEqual({});
  });

  it("uploads older than the server keeps them are sent again", async () => {
    const actions = draftPhotoActions(ORDER, "comments");
    actions.addFiles([photo("a.png")], inboxRu);
    await settle();
    const first = readDraft(ORDER, "comments").photos[0].key;
    expect(actions.refreshStale()).toBe(false);
    expect(actions.refreshStale(Date.now() + PENDING_PHOTO_MAX_AGE_MS)).toBe(true);
    await settle();
    expect(readDraft(ORDER, "comments").photos[0]).toMatchObject({ status: "done" });
    expect(readDraft(ORDER, "comments").photos[0].key).not.toBe(first);
  });

  it("«Перенести в комментарии»: joins what is written there; photos over the limit stay in the chat", async () => {
    updateDraft(ORDER, "comments", (d) => ({ ...d, text: "уже есть" }));
    updateDraft(ORDER, "client", (d) => ({ ...d, text: "@Виктор глянь" }));
    draftPhotoActions(ORDER, "comments").addFiles([1, 2, 3].map((n) => photo(`c${n}.png`)), inboxRu);
    const fits = DISCUSSION_PHOTOS_PER_MESSAGE - 3;
    const chat = Array.from({ length: fits + 1 }, (_, i) => `k${i + 1}.png`);
    draftPhotoActions(ORDER, "client").addFiles(chat.map(photo), inboxRu);
    // Moved at once, while the photos are still being prepared: none may vanish.
    moveDraftToComments(ORDER, inboxRu);
    await settle();
    await settle();
    expect(readDraft(ORDER, "comments")).toMatchObject({ text: "уже есть @Виктор глянь", moved: true });
    expect(readDraft(ORDER, "comments").photos.map((p) => p.fileName)).toEqual(["c1.png", "c2.png", "c3.png", ...chat.slice(0, fits)]);
    expect(readDraft(ORDER, "client").photos.map((p) => p.fileName)).toEqual([chat[fits]]);
    expect(readDraft(ORDER, "client").text).toBe("");
  });

  it("a moved text over the limit is moved whole", () => {
    updateDraft(ORDER, "comments", (d) => ({ ...d, text: "а".repeat(700) }));
    updateDraft(ORDER, "client", (d) => ({ ...d, text: "б".repeat(700) }));
    moveDraftToComments(ORDER, inboxRu);
    const { text } = readDraft(ORDER, "comments");
    expect(text).toBe(`${"а".repeat(700)} ${"б".repeat(700)}`);
    expect(isTooLong(text)).toBe(true);
  });

  it("logout deletes everything; the uploads while the session still lives", async () => {
    draftPhotoActions(ORDER, "comments").addFiles([photo("a.png")], inboxRu);
    await settle();
    updateDraft(ORDER, "client", (d) => ({ ...d, text: "клиенту" }));
    let gone = 0;
    await logoutWithDrafts(async () => {
      gone = discarded.length;
      return new Response("{}");
    });
    expect(gone).toBe(1);
    expect(useDiscussions.getState().drafts).toEqual({});
  });

  it("a logout that failed loses nothing: the text stays, the photo is sent up again", async () => {
    draftPhotoActions(ORDER, "comments").addFiles([photo("a.png")], inboxRu);
    await settle();
    const first = readDraft(ORDER, "comments").photos[0].key;
    updateDraft(ORDER, "comments", (d) => ({ ...d, text: "не потеряйся" }));
    for (const answer of [new Response("{}", { status: 500 }), null]) {
      expect((await logoutWithDrafts(async () => answer))?.ok ?? false).toBe(false);
      await settle();
      const d = readDraft(ORDER, "comments");
      expect(d).toMatchObject({ text: "не потеряйся", photos: [{ status: "done", fileName: "a.png" }] });
      expect(d.photos[0].key).not.toBe(first);
    }
  });

  it("one message at a time; a refused one is back in the draft, also with its panel closed", async () => {
    draftPhotoActions(ORDER, "client").addFiles([photo("a.png")], inboxRu);
    await settle();
    updateDraft(ORDER, "client", (d) => ({ ...d, text: "да" }));
    const sent = beginSend(ORDER, "client")!;
    expect(sent).toMatchObject({ text: "да", photos: [{ fileName: "a.png" }] });
    expect(readDraft(ORDER, "client")).toMatchObject({ text: "", photos: [] });
    updateDraft(ORDER, "client", (d) => ({ ...d, text: "Когда" }));
    // Enter again before the answer: nothing goes, nothing is lost.
    expect(beginSend(ORDER, "client")).toBeNull();
    expect(readDraft(ORDER, "client").text).toBe("Когда");
    endSend(ORDER, "client", sent, "failed");
    expect(readDraft(ORDER, "client")).toMatchObject({ text: "да Когда", photos: [{ fileName: "a.png" }], sending: null });
    endSend(ORDER, "client", beginSend(ORDER, "client")!, "sent");
    expect(useDiscussions.getState().drafts).toEqual({});
    expect(discarded).toEqual([]);
  });

  it("a send refused after another user signed in does not hand them the text", () => {
    updateDraft(ORDER, "comments", (d) => ({ ...d, text: "моё" }));
    const sent = beginSend(ORDER, "comments")!;
    bindDiscussionsTo("someone-else");
    endSend(ORDER, "comments", sent, "failed");
    expect(useDiscussions.getState().drafts).toEqual({});
  });

  it("another user in the same tab sees nothing of the previous one", () => {
    updateDraft(ORDER, "comments", (d) => ({ ...d, text: "моё" }));
    useDiscussions.getState().open({ orderId: ORDER, orderNumber: 1, channel: "comments", lineId: null });
    expect(bindDiscussionsTo("me")).toBe(false);
    expect(readDraft(ORDER, "comments").text).toBe("моё");
    expect(bindDiscussionsTo("someone-else")).toBe(true);
    expect(useDiscussions.getState()).toMatchObject({ drafts: {}, target: null });
  });
});

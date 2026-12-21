import { describe, expect, it } from "vitest";
import {
  CLIENT_ESCALATE_MS,
  clientMessageReasons,
  clientNoticeAt,
  clientWaitingSince,
  commentAudience,
  commentReasons,
  orderInWorkshop,
  recipientChips,
  rowReasons,
  type AudienceOrder,
  type CommentFacts,
} from "./audience";

const anna = { id: "anna", role: "admin" };
const maria = { id: "maria", role: "admin" };
const viktor = { id: "viktor", role: "superadmin" };
const ivan = { id: "ivan", role: "workshop" };
const vlad = { id: "vlad", role: "workshop" };
const buh = { id: "buh", role: "accountant" };
const STAFF = [anna, maria, viktor, ivan, vlad];

const order = (o: Partial<AudienceOrder> = {}): AudienceOrder => ({
  createdBy: null,
  sentToWorkshopBy: null,
  inWorkshop: false,
  writerIds: [],
  mentionedIds: [],
  ...o,
});
const by = (author: { id: string; role: string }, c: Partial<CommentFacts> = {}): CommentFacts => ({
  authorId: author.id,
  authorRole: author.role,
  mentionedIds: [],
  ...c,
});
const who = (c: CommentFacts, o: AudienceOrder) => commentAudience(c, o, STAFF).map((r) => r.user.id);

describe("who a staff comment is for", () => {
  it("participants, without any tag: the creator, the one who sent it, people who wrote", () => {
    const o = order({ createdBy: "anna", sentToWorkshopBy: "maria", inWorkshop: true, writerIds: ["ivan"] });
    expect(who(by(ivan), o)).toEqual(["anna", "maria"]);
    expect(commentReasons(anna, by(ivan), o, STAFF)).toEqual(["created"]);
    expect(commentReasons(maria, by(ivan), o, STAFF)).toEqual(["sent"]);
    expect(commentReasons(viktor, by(ivan), o, STAFF)).toEqual([]);
  });

  it("never my own message", () => {
    const o = order({ createdBy: "anna", writerIds: ["anna"] });
    expect(commentReasons(anna, by(anna, { mentionedIds: ["anna"], replyToUserId: "anna" }), o, STAFF)).toEqual([]);
  });

  it("an order in the workshop: a manager's message reaches the whole workshop", () => {
    const o = order({ createdBy: "anna", inWorkshop: true });
    expect(who(by(anna), o)).toEqual(["ivan", "vlad"]);
    expect(commentReasons(ivan, by(anna), o, STAFF)).toEqual(["workshop"]);
  });

  it("the workshop's own message does not ring the other workshop people", () => {
    const o = order({ createdBy: "anna", inWorkshop: true, writerIds: ["ivan"] });
    expect(who(by(ivan), o)).toEqual(["anna"]);
  });

  it("not in the workshop: the workshop hears nothing unless tagged or taking part", () => {
    const o = order({ createdBy: "anna" });
    expect(who(by(anna), o)).toEqual([]);
    expect(who(by(anna, { mentionedIds: ["vlad"] }), o)).toEqual(["vlad"]);
    expect(who(by(anna), order({ createdBy: "anna", writerIds: ["ivan"] }))).toEqual(["ivan"]);
  });

  it("a dealer order nobody of the studio owns: every admin, until one of them writes", () => {
    const o = order({ createdBy: "dealer-user", sentToWorkshopBy: "dealer-user", inWorkshop: true });
    expect(who(by(ivan), o)).toEqual(["anna", "maria", "viktor"]);
    expect(commentReasons(maria, by(ivan), o, STAFF)).toEqual(["unowned"]);
    // The writing admin owns it from this very message on: only the workshop is told.
    expect(who(by(anna), o)).toEqual(["ivan", "vlad"]);
    // Next message of the workshop: Anna only.
    expect(who(by(ivan), { ...o, writerIds: ["ivan", "anna"] })).toEqual(["anna"]);
  });

  it("a workshop person who created the order is a participant, not an admin owner", () => {
    const o = order({ createdBy: "ivan" });
    expect(who(by(vlad), o)).toEqual(["anna", "maria", "viktor", "ivan"]);
  });

  it("a tag adds people and never removes participants", () => {
    const o = order({ createdBy: "anna", inWorkshop: true });
    expect(who(by(ivan, { mentionedIds: ["viktor"] }), o)).toEqual(["anna", "viktor"]);
    expect(commentReasons(viktor, by(ivan, { mentionedIds: ["viktor"] }), o, STAFF)).toEqual(["mention"]);
  });

  it("an answer to me: «reply», also when the answered author got a mention row", () => {
    const o = order({ createdBy: "anna", writerIds: ["maria"], mentionedIds: ["maria"] });
    expect(commentReasons(maria, by(anna, { replyToUserId: "maria", mentionedIds: ["maria"] }), o, STAFF)).toEqual([
      "reply",
      "wrote",
    ]);
  });

  it("mentioned here before: still a participant", () => {
    const o = order({ createdBy: "anna", mentionedIds: ["viktor"] });
    expect(commentReasons(viktor, by(anna), o, STAFF)).toEqual(["mentionedBefore"]);
  });

  it("accountants and clients are nobody", () => {
    const o = order({ createdBy: "buh", writerIds: ["buh"] });
    expect(commentReasons(buh, by(anna, { mentionedIds: ["buh"] }), o, [...STAFF, buh])).toEqual([]);
    expect(commentReasons({ id: "c", role: "customer" }, by(anna), order({ createdBy: "c" }), STAFF)).toEqual([]);
  });

  it("in the workshop = the flag and a workshop-phase status", () => {
    expect(orderInWorkshop({ isWorkshop: true, status: "WORKSHOP_PRINTING" })).toBe(true);
    expect(orderInWorkshop({ isWorkshop: true, status: "RETURNED_TO_STUDIO" })).toBe(false);
    expect(orderInWorkshop({ isWorkshop: false, status: "SENT_TO_WORKSHOP" })).toBe(false);
  });
});

describe("who a client's message is for", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  const ago = (min: number) => new Date(now.getTime() - min * 60_000);
  const reasons = (u: { id: string; role: string }, o: AudienceOrder, min: number, waiting: Date | null = ago(min)) =>
    clientMessageReasons(u, { createdAt: ago(min), waitingSince: waiting }, o, STAFF, now);

  it("the admin who takes part; never the workshop", () => {
    const o = order({ createdBy: "anna", inWorkshop: true, writerIds: ["ivan"] });
    expect(reasons(anna, o, 5)).toEqual(["created"]);
    expect(reasons(maria, o, 5)).toEqual([]);
    expect(reasons(ivan, o, 500)).toEqual([]);
  });

  it("nobody of the studio takes part: every admin at once", () => {
    const o = order({ createdBy: "dealer-user" });
    expect([anna, maria, viktor].map((u) => reasons(u, o, 1))).toEqual([["unowned"], ["unowned"], ["unowned"]]);
  });

  it("more than 30 minutes without an answer: every admin", () => {
    const o = order({ createdBy: "anna" });
    expect(reasons(maria, o, 30)).toEqual([]);
    expect(reasons(maria, o, 31)).toEqual(["clientWaiting"]);
    expect(reasons(anna, o, 31)).toEqual(["created", "clientWaiting"]);
    // A second message a minute ago: the client waits since the first one.
    expect(clientMessageReasons(maria, { createdAt: ago(1), waitingSince: ago(40) }, o, STAFF, now)).toEqual(["clientWaiting"]);
    // Answered: nobody waits.
    expect(reasons(maria, o, 45, null)).toEqual([]);
  });

  it("waiting starts at the first message after the studio's last one", () => {
    const m = (min: number, fromClient: boolean) => ({ createdAt: ago(min), fromClient });
    expect(clientWaitingSince([m(50, true), m(40, false), m(20, true), m(10, true)])).toEqual(ago(20));
    expect(clientWaitingSince([m(20, true), m(10, false)])).toBeNull();
    expect(clientWaitingSince([m(10, true), m(20, true)])).toEqual(ago(20));
    expect(clientWaitingSince([])).toBeNull();
    expect(clientWaitingSince([m(50, true)], "DELIVERED")).toBeNull();
  });

  it("an escalated message becomes a notice when the 30 minutes are over", () => {
    const m = { createdAt: ago(40), waitingSince: ago(40) };
    expect(clientNoticeAt(m, ["created", "clientWaiting"])).toEqual(ago(40));
    expect(clientNoticeAt(m, ["clientWaiting"]).getTime()).toBe(ago(40).getTime() + CLIENT_ESCALATE_MS);
    expect(clientNoticeAt({ createdAt: ago(2), waitingSince: ago(40) }, ["clientWaiting"])).toEqual(ago(2));
  });
});

describe("reasons on a row", () => {
  it("a tag and one more, not the whole list", () => {
    expect(rowReasons(["mention", "created", "sent", "wrote"])).toEqual(["mention", "created"]);
    expect(rowReasons(["created", "sent"])).toEqual(["created"]);
    expect(rowReasons(["reply"])).toEqual(["reply"]);
    expect(rowReasons([])).toEqual([]);
  });
});

describe("«Получат» chips", () => {
  const chips = (ids: string[], author = "anna") =>
    recipientChips(
      STAFF.filter((u) => ids.includes(u.id)),
      STAFF,
      author,
    ).map((c) => (c.kind === "user" ? c.user.id : `${c.kind}:${c.count}`));

  it("whole groups become one chip, others by name", () => {
    expect(chips(["ivan", "vlad"])).toEqual(["workshop:2"]);
    expect(chips(["ivan"])).toEqual(["ivan"]);
    expect(chips(["anna", "maria", "viktor", "ivan"], "vlad")).toEqual(["allAdmins:3", "ivan"]);
    expect(chips(["maria", "viktor", "ivan", "vlad"])).toEqual(["allAdmins:2", "workshop:2"]);
    expect(chips([])).toEqual([]);
  });

  it("many separate names are cut to «ещё N»", () => {
    const staff = Array.from({ length: 8 }, (_, i) => ({ id: `a${i}`, role: "admin" }));
    const out = recipientChips(staff.slice(0, 6), staff, null);
    expect(out.map((c) => c.kind)).toEqual(["user", "user", "user", "more"]);
    expect(out.at(-1)).toMatchObject({ kind: "more", count: 3 });
  });
});

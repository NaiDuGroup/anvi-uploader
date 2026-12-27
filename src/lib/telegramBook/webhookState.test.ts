/** Bot status for the admin block: webhook + getMe (privacy) — against a mocked `fetch`, never the real API. */
import { describe, expect, it, vi } from "vitest";
import { createBookClient } from "./client";
import { bookWebhookState } from "./webhookState";

const ENV = { ADMIN_PUBLIC_BASE_URL: "https://print.anvi.md" };

function client(results: Record<string, unknown>) {
  const calls: Array<{ method: string; body: Record<string, unknown> }> = [];
  const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const method = String(url).split("/").pop()!;
    calls.push({ method, body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {} });
    const result = results[method];
    return result === undefined ? Response.json({ ok: false }, { status: 500 }) : Response.json({ ok: true, result });
  });
  return { calls, client: createBookClient({ token: "1:T", fetch: fetchMock as unknown as typeof fetch, console: { error: () => {} } }) };
}

describe("bookWebhookState", () => {
  it("connected + Group Privacy off", async () => {
    const { client: c } = client({
      getWebhookInfo: { url: "https://print.anvi.md/api/telegram/book", pending_update_count: 0 },
      getMe: { id: 1, username: "anvi_buh_bot", can_read_all_group_messages: true },
    });
    expect(await bookWebhookState(c, ENV)).toMatchObject({
      reachable: true,
      connected: true,
      bot: { username: "anvi_buh_bot", canReadAllGroupMessages: true },
    });
  });

  it("privacy on → canReadAllGroupMessages false; getMe failing → bot null", async () => {
    const on = client({ getWebhookInfo: { url: "" }, getMe: { id: 1, username: "b" } });
    expect((await bookWebhookState(on.client, ENV)).bot).toEqual({ username: "b", canReadAllGroupMessages: false });
    const down = client({ getWebhookInfo: { url: "" } });
    expect((await bookWebhookState(down.client, ENV)).bot).toBeNull();
  });

  it("no token → no Telegram call", async () => {
    expect(await bookWebhookState(null, ENV)).toEqual({ connected: false, reachable: false, expectedUrl: "https://print.anvi.md/api/telegram/book" });
  });

  it("sendMessage with replyTo sends reply_parameters", async () => {
    const { client: c, calls } = client({ sendMessage: { message_id: 5 } });
    await c.sendMessage(-100, "hi", undefined, { replyTo: 42 });
    expect(calls[0]!.body).toMatchObject({ chat_id: -100, reply_parameters: { message_id: 42, allow_sending_without_reply: true } });
    await c.sendMessage(200, "hi");
    expect(calls[1]!.body.reply_parameters).toBeUndefined();
  });
});

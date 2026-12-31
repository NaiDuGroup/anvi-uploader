/**
 * E-mail provider abstraction. With `RESEND_API_KEY` + `EMAIL_FROM` set, mail
 * goes through the Resend HTTP API (plain `fetch`, no SDK). Without them the
 * e-mail is only logged (console; the full text outside production) and
 * counts as sent. Every attempt is recorded in `email_log` (no bodies — they
 * hold login links). `sendEmail` never throws: callers (checkout, payment,
 * admin) must not fail because of mail.
 *
 * Optional: several recipients (`to` as a list, one e-mail), file attachments
 * (Resend `attachments`, base64) and a display name for the sender
 * (`fromName`, the address stays the one in `EMAIL_FROM`).
 */

type Env = Readonly<Record<string, string | undefined>>;

export interface EmailAttachment {
  filename: string;
  content: Uint8Array;
}

export interface OutgoingEmail {
  /** One address, or several for one e-mail to all of them. */
  to: string | readonly string[];
  /** Blind copies of the same e-mail; the other recipients do not see them. */
  bcc?: readonly string[];
  subject: string;
  html: string;
  text: string;
  /** Template id for the log («login», «order_paid», …). */
  template: string;
  lang?: string | null;
  orderId?: string | null;
  shopCustomerId?: string | null;
  replyTo?: string | null;
  attachments?: readonly EmailAttachment[];
  /** Display name for «From» (e.g. the company name); the address comes from `EMAIL_FROM`. */
  fromName?: string | null;
  /** The provider sends one e-mail per key (24 h), however often the request is repeated. */
  idempotencyKey?: string;
}

export interface SendResult {
  provider: "resend" | "console";
  status: "sent" | "logged" | "failed";
  providerId?: string;
  error?: string;
}

export interface EmailLogRow {
  to: string;
  template: string;
  subject: string;
  lang: string | null;
  provider: string;
  status: string;
  providerId: string | null;
  error: string | null;
  orderId: string | null;
  shopCustomerId: string | null;
}

export interface EmailDeps {
  env?: Env;
  fetch?: typeof fetch;
  /** Writes one `email_log` row; failures are ignored. */
  log?: (row: EmailLogRow) => Promise<unknown>;
  console?: Pick<Console, "info" | "error">;
}

export function emailProviderConfigured(env: Env = process.env): boolean {
  return Boolean(env.RESEND_API_KEY?.trim() && env.EMAIL_FROM?.trim());
}

const RESEND_URL = "https://api.resend.com/emails";

/** `Name <addr>` or a bare address → the address. */
function addressOf(from: string): string {
  const m = /<([^>]+)>/.exec(from);
  return (m ? m[1]! : from).trim();
}

/** «From» header: `EMAIL_FROM` as is, or its address under another display name. */
export function fromHeader(emailFrom: string, fromName?: string | null): string {
  const name = fromName?.replace(/[<>"\r\n]/g, " ").replace(/\s+/g, " ").trim();
  return name ? `"${name}" <${addressOf(emailFrom)}>` : emailFrom.trim();
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
}
const TIMEOUT_MS = 8000;

async function defaultLog(row: EmailLogRow) {
  const { prisma } = await import("@/lib/prisma");
  return prisma.emailLog.create({ data: row });
}

export async function sendEmail(mail: OutgoingEmail, deps: EmailDeps = {}): Promise<SendResult> {
  const env = deps.env ?? process.env;
  const out = deps.console ?? console;
  const log = deps.log ?? defaultLog;
  let result: SendResult;
  const toList = (typeof mail.to === "string" ? [mail.to] : [...mail.to]).filter(Boolean);
  const toText = toList.join(", ");
  const files = mail.attachments?.length ? ` (+${mail.attachments.length} file)` : "";
  try {
    if (!emailProviderConfigured(env)) {
      if (env.NODE_ENV === "production") {
        out.info(`[email] (no provider) ${mail.template} → ${toText}: ${mail.subject}${files}`);
      } else {
        out.info(`[email] (no provider) ${mail.template} → ${toText}${files}\nSubject: ${mail.subject}\n\n${mail.text}\n[/email]`);
      }
      result = { provider: "console", status: "logged" };
    } else {
      const doFetch = deps.fetch ?? fetch;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
      try {
        const res = await doFetch(RESEND_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.RESEND_API_KEY!.trim()}`,
            "Content-Type": "application/json",
            ...(mail.idempotencyKey ? { "Idempotency-Key": mail.idempotencyKey } : {}),
          },
          body: JSON.stringify({
            from: fromHeader(env.EMAIL_FROM!, mail.fromName),
            to: toList,
            ...(mail.bcc?.length ? { bcc: [...mail.bcc] } : {}),
            subject: mail.subject,
            html: mail.html,
            text: mail.text,
            ...(mail.replyTo || env.EMAIL_REPLY_TO?.trim() ? { reply_to: mail.replyTo || env.EMAIL_REPLY_TO!.trim() } : {}),
            ...(mail.attachments?.length
              ? { attachments: mail.attachments.map((a) => ({ filename: a.filename, content: toBase64(a.content) })) }
              : {}),
          }),
          signal: ctrl.signal,
        });
        const body = (await res.json().catch(() => null)) as { id?: string; message?: string } | null;
        result = res.ok
          ? { provider: "resend", status: "sent", ...(body?.id ? { providerId: body.id } : {}) }
          : { provider: "resend", status: "failed", error: `${res.status} ${body?.message ?? ""}`.trim().slice(0, 300) };
      } finally {
        clearTimeout(timer);
      }
      if (result.status === "failed") out.error(`[email] resend failed ${mail.template} → ${toText}: ${result.error}`);
    }
  } catch (e) {
    result = { provider: emailProviderConfigured(env) ? "resend" : "console", status: "failed", error: String(e).slice(0, 300) };
    out.error(`[email] send failed ${mail.template} → ${toText}:`, e);
  }
  try {
    await log({
      to: toText.slice(0, 600),
      template: mail.template,
      subject: mail.subject.slice(0, 300),
      lang: mail.lang ?? null,
      provider: result.provider,
      status: result.status,
      providerId: result.providerId ?? null,
      error: result.error ?? null,
      orderId: mail.orderId ?? null,
      shopCustomerId: mail.shopCustomerId ?? null,
    });
  } catch (e) {
    out.error("[email] log write failed:", e);
  }
  return result;
}

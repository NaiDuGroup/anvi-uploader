/**
 * Bookkeeping bot settings from env (server only). A separate bot from the staff alerts one
 * (`src/lib/notify/telegram.ts`, TELEGRAM_BOT_TOKEN): see docs/telegram-book-bot.md.
 *
 * - `TELEGRAM_BOOK_BOT_TOKEN` — token from @BotFather;
 * - `TELEGRAM_BOOK_WEBHOOK_SECRET` — 32+ chars of A–Z a–z 0–9 _ - (Telegram's secret_token);
 * - `TELEGRAM_BOOK_USERS` — allow-list `123456789=Анатолий*,987654321=Виталий` («*» marks the owner);
 * - `TELEGRAM_BOOK_CHAT_ID` — optional: the one staff group the bot works in (negative id, e.g.
 *   -1001234567890). Private chats work with or without it.
 */
import { timingSafeEqual } from "node:crypto";
import { PRINT_ORIGIN } from "@/lib/storefront/shopHost";
import type { TgBotStatus, TgBotUser } from "./types";

type Env = Readonly<Record<string, string | undefined>>;

export const WEBHOOK_PATH = "/api/telegram/book";

export function bookBotToken(env: Env = process.env): string | null {
  return env.TELEGRAM_BOOK_BOT_TOKEN?.trim() || null;
}

/** Telegram accepts 1–256 chars of A–Z a–z 0–9 _ -; we ask for at least 32. */
export const SECRET_RE = /^[A-Za-z0-9_-]{32,256}$/;

export function bookBotSecret(env: Env = process.env): string | null {
  const s = env.TELEGRAM_BOOK_WEBHOOK_SECRET?.trim() ?? "";
  return SECRET_RE.test(s) ? s : null;
}

/** Constant-time comparison of the `X-Telegram-Bot-Api-Secret-Token` header with the secret. */
export function secretMatches(header: string | null | undefined, secret: string | null): boolean {
  if (!secret || typeof header !== "string" || header.length === 0) return false;
  const a = Buffer.from(header, "utf8");
  const b = Buffer.from(secret, "utf8");
  if (a.length !== b.length) {
    // Still spend the comparison so the length is not the only thing that answers fast.
    timingSafeEqual(b, b);
    return false;
  }
  return timingSafeEqual(a, b);
}

/** `123=Анатолий*, 456=Виталий` → users (bad parts are skipped). */
export function parseBookUsers(raw: string | null | undefined): TgBotUser[] {
  const out: TgBotUser[] = [];
  const seen = new Set<string>();
  for (const part of (raw ?? "").split(/[,;\n]/)) {
    const m = /^\s*(\d{1,20})\s*(?:=\s*(.*?))?\s*$/.exec(part);
    if (!m) continue;
    const id = m[1]!;
    if (seen.has(id)) continue;
    let name = (m[2] ?? "").trim();
    const owner = name.endsWith("*");
    if (owner) name = name.slice(0, -1).trim();
    seen.add(id);
    out.push({ id, name: name.slice(0, 60) || `id ${id}`, owner });
  }
  return out;
}

export function bookUsers(env: Env = process.env): TgBotUser[] {
  return parseBookUsers(env.TELEGRAM_BOOK_USERS);
}

export function findBookUser(id: string | number, env: Env = process.env): TgBotUser | null {
  const key = String(id);
  return bookUsers(env).find((u) => u.id === key) ?? null;
}

/** Group / supergroup ids are negative integers. */
export const CHAT_ID_RE = /^-\d{1,20}$/;

/** The staff group id (`TELEGRAM_BOOK_CHAT_ID`), null when unset or not a group id. */
export function bookChatId(env: Env = process.env): string | null {
  const raw = (env.TELEGRAM_BOOK_CHAT_ID ?? "").trim();
  return CHAT_ID_RE.test(raw) ? raw : null;
}

/** `TELEGRAM_BOOK_BOT_USERNAME` (optional, «@» and case ignored): our bot when Telegram's getMe does not answer. */
export function bookBotUsernameEnv(env: Env = process.env): string | null {
  const raw = (env.TELEGRAM_BOOK_BOT_USERNAME ?? "").trim().replace(/^@/, "").toLowerCase();
  return /^[a-z0-9_]{3,64}$/.test(raw) ? raw : null;
}

/** Staff admin origin (same rule as `adminPublicOrigin` of the staff alerts): `ADMIN_PUBLIC_BASE_URL`, else print.anvi.md. */
export function bookAdminOrigin(env: Env = process.env): string {
  const raw = env.ADMIN_PUBLIC_BASE_URL?.trim();
  return raw && /^https?:\/\//.test(raw) ? raw.replace(/\/+$/, "") : PRINT_ORIGIN;
}

export function bookWebhookUrl(env: Env = process.env): string {
  return `${bookAdminOrigin(env)}${WEBHOOK_PATH}`;
}

/** What the admin page shows (never the token or the secret). */
export function bookBotStatus(env: Env = process.env): TgBotStatus {
  return {
    hasToken: bookBotToken(env) !== null,
    hasSecret: bookBotSecret(env) !== null,
    users: bookUsers(env),
    groupChatId: bookChatId(env),
    webhookUrl: bookWebhookUrl(env),
  };
}

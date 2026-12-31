import { PRINT_ORIGIN } from "@/lib/storefront/shopHost";
import { dayDotMonth } from "./labDates";
import { dayKeyOf } from "@/lib/shop/report/period";
import type { LabGroup } from "./labFiles";

/**
 * The e-mail to the lab, in Romanian: the studio's own text from the settings,
 * the list of folders and the download link. No customer names or phones.
 * Pure (unit-tested).
 */
export interface LabEmailInput {
  settings: { email: string; emailCopies: readonly string[]; subject: string; message: string };
  folderName: string;
  groups: readonly LabGroup[];
  token: string;
  expiresAt: Date;
  bytes: number;
  env?: Readonly<Record<string, string | undefined>>;
}

/** Links the lab opens go to the staff site's domain (no shop pages around them). */
export function labDownloadUrl(token: string, env: Readonly<Record<string, string | undefined>> = process.env): string {
  const raw = env.ADMIN_PUBLIC_BASE_URL?.trim();
  const origin = raw && /^https?:\/\//.test(raw) ? raw.replace(/\/+$/, "") : PRINT_ORIGIN;
  return `${origin}/api/photo-lab/${token}`;
}

/**
 * A plain address the mail provider takes. Strict on purpose: one bad address
 * among the recipients makes it refuse the whole e-mail, the lab's too.
 */
export function isEmailAddress(v: string): boolean {
  if (v.length > 254) return false;
  const [local, domain, ...more] = v.split("@");
  if (!local || !domain || more.length > 0 || local.length > 64) return false;
  if (!/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(local)) return false;
  return /^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+([A-Za-z]{2,63}|xn--[A-Za-z0-9-]{1,58}[A-Za-z0-9])$/.test(domain);
}

export const MAX_EMAIL_COPIES = 5;

export type EmailCopies = { ok: true; list: string[] } | { ok: false; error: "bad_copy"; value: string } | { ok: false; error: "too_many_copies" };

/** «Копия письма» as typed (comma separated) → addresses; repeats and the lab's own address are dropped. */
export function parseEmailCopies(text: string, labAddress: string): EmailCopies {
  const seen = new Set([labAddress.trim().toLowerCase()]);
  const list: string[] = [];
  for (const value of text.split(/[,;\n]/).map((v) => v.trim()).filter(Boolean)) {
    if (!isEmailAddress(value)) return { ok: false, error: "bad_copy", value };
    if (seen.has(value.toLowerCase())) continue;
    seen.add(value.toLowerCase());
    list.push(value);
  }
  return list.length > MAX_EMAIL_COPIES ? { ok: false, error: "too_many_copies" } : { ok: true, list };
}

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function sizeText(bytes: number): string {
  const mb = bytes / 1_000_000;
  return mb >= 1000 ? `${(mb / 1000).toFixed(1).replace(".", ",")} GB` : `${Math.max(1, Math.round(mb))} MB`;
}

export function labEmail(p: LabEmailInput): { to: string; bcc: readonly string[]; subject: string; text: string; html: string; lang: string } {
  const url = labDownloadUrl(p.token, p.env);
  const until = dayDotMonth(dayKeyOf(p.expiresAt));
  // The folder name keeps two shipments of a day apart in the lab's inbox.
  const subject = p.settings.subject ? `${p.settings.subject} – ${p.folderName}` : p.folderName;
  const total = p.groups.reduce((n, g) => n + g.photos, 0);
  const groups = p.groups.map((g) => `${g.folder}: ${g.photos}`);
  const foot = `Linkul este valabil până la ${until}. Arhiva: ${sizeText(p.bytes)}.`;
  const text = [p.settings.message, p.folderName, groups.join("\n"), `Total: ${total}`, `Descarcă arhiva: ${url}`, foot].filter(Boolean).join("\n\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111">
${p.settings.message ? `<p>${esc(p.settings.message).replace(/\n/g, "<br>")}</p>` : ""}
<p><b>${esc(p.folderName)}</b></p>
<ul>${groups.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>
<p>Total: ${total}</p>
<p><a href="${esc(url)}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;text-decoration:none;border-radius:8px">Descarcă arhiva</a></p>
<p style="color:#666;font-size:13px">${esc(foot)}<br>${esc(url)}</p>
</div>`;
  return { to: p.settings.email, bcc: p.settings.emailCopies, subject, text, html, lang: "ro" };
}

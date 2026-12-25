"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";
import { toast } from "sonner";
import { BellRing, Copy, Loader2, Mail, MessageCircle, Pencil, PauseCircle, Phone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useDialogFocus, useEscapeToClose } from "@/hooks/useDialogFocus";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { fetcher } from "@/lib/swr/fetcher";
import { formatShortDate } from "@/lib/reconciliation/labels";
import type { Locale } from "@/lib/i18n/types";
import type { CounterpartyContactDto, ReminderContextResponse } from "@/lib/bookkeeping/reminderLoad";
import {
  buildReminderText,
  formatReminderPhone,
  reminderAgeDays,
  viberReminderHref,
  whatsappReminderHref,
  type ContactSuggestions,
  type LastReminder,
  type ReminderChannel,
  type ReminderLang,
} from "@/lib/bookkeeping/reminders";
import { getReminderLabels, reminderStateText, type ReminderLabels } from "@/lib/bookkeeping/reminderLabels";
import { cn } from "@/lib/utils";
import { AdminConfirmDialog } from "../AdminConfirmDialog";
import { getBookkeepingLabels } from "@/lib/bookkeeping/labels";
import { InvoiceSignChip, useMoney } from "./ui";

export const reminderApi = (idno: string) => `/api/admin/bookkeeping/reminders/${encodeURIComponent(idno)}`;
const contactApi = (idno: string) => `/api/admin/bookkeeping/contacts/${encodeURIComponent(idno)}`;

const day = (d: string) => formatShortDate(`${d}T12:00:00Z`);
const subscribeNoop = () => () => {};

function chisinauTime(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale === "ro" ? "ro-RO" : "ru-RU", {
    timeZone: "Europe/Chisinau",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

// ─── «напомнили 3 дн. назад (WhatsApp)» ─────────────────────────────────────

export function ReminderState({
  last,
  className,
  showNever = false,
  withWho = false,
}: {
  last: LastReminder | null | undefined;
  className?: string;
  showNever?: boolean;
  withWho?: boolean;
}) {
  const locale = useLanguageStore((s) => s.locale);
  const L = getReminderLabels(locale);
  if (!last && !showNever) return null;
  const age = last ? reminderAgeDays(last, new Date()) : null;
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs", last ? "text-emerald-700" : "text-gray-400", className)}>
      <BellRing className="h-3 w-3 shrink-0" aria-hidden />
      <span>
        {reminderStateText(last, age, L)}
        {withWho && last?.by ? ` · ${last.by}` : ""}
      </span>
    </span>
  );
}

// ─── «Контакты для напоминаний» ─────────────────────────────────────────────

export function ReminderContactsBlock({
  idno,
  contact,
  suggestions,
  defaultLang,
  canEdit,
  onSaved,
  bare = false,
}: {
  idno: string;
  contact: CounterpartyContactDto | null;
  suggestions: ContactSuggestions;
  defaultLang: ReminderLang;
  canEdit: boolean;
  onSaved: (c: CounterpartyContactDto) => void | Promise<unknown>;
  /** Inside the dialog: no card frame. */
  bare?: boolean;
}) {
  const locale = useLanguageStore((s) => s.locale);
  const L = getReminderLabels(locale);
  const C = L.contacts;
  const [editing, setEditing] = useState(false);
  const [emails, setEmails] = useState("");
  const [phone, setPhone] = useState("");
  const [person, setPerson] = useState("");
  const [lang, setLang] = useState<"" | ReminderLang>("");
  const [paused, setPaused] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function start() {
    setEmails(contact?.emails.join(", ") ?? suggestions.emails.join(", "));
    setPhone(contact?.phone ? formatReminderPhone(contact.phone) : suggestions.phones[0] ? formatReminderPhone(suggestions.phones[0]) : "");
    setPerson(contact?.contactName ?? suggestions.names[0] ?? "");
    setLang(contact?.language ?? "");
    setPaused(contact?.remindersPaused ?? false);
    setReason(contact?.pauseReason ?? "");
    setError(null);
    setEditing(true);
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(contactApi(idno), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          emails,
          phone,
          contactName: person,
          language: lang || null,
          remindersPaused: paused,
          pauseReason: reason,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; invalid?: string[]; contact?: CounterpartyContactDto };
      if (!res.ok || !body.contact) {
        setError(
          body.error === "invalid_email"
            ? C.invalidEmail((body.invalid ?? []).join(", "))
            : body.error === "invalid_phone"
              ? C.invalidPhone
              : body.error === "too_many_emails"
                ? C.tooMany
                : C.error,
        );
        return;
      }
      await onSaved(body.contact);
      toast.success(C.saved);
      setEditing(false);
    } catch {
      setError(C.error);
    } finally {
      setBusy(false);
    }
  }

  const hasAny = Boolean(contact && (contact.emails.length || contact.phone || contact.contactName));
  const unsavedHint =
    !contact && (suggestions.emails.length || suggestions.phones.length) ? (
      <p className="mt-1 text-xs text-gray-500">
        {C.suggestions}{" "}
        {[...suggestions.emails, ...suggestions.phones.map(formatReminderPhone)].join(", ")}
      </p>
    ) : null;

  const body = editing ? (
    <div className="space-y-3">
      <label className="block text-sm">
        <span className="mb-1 block text-xs font-semibold text-gray-500">{C.emails}</span>
        <Input value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="buh@firma.md" className="h-10 md:h-9" />
        <span className="mt-0.5 block text-xs text-gray-400">{C.emailsHint}</span>
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-semibold text-gray-500">{C.phone}</span>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" className="h-10 md:h-9" />
          <span className="mt-0.5 block text-xs text-gray-400">{C.phoneHint}</span>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-semibold text-gray-500">{C.person}</span>
          <Input value={person} onChange={(e) => setPerson(e.target.value)} className="h-10 md:h-9" />
        </label>
      </div>
      {suggestions.emails.length + suggestions.phones.length + suggestions.names.length > 0 ? (
        <div className="text-xs text-gray-500">
          <span>{C.suggestions}</span>
          <div className="mt-1 flex flex-wrap gap-1">
            {suggestions.emails.map((e) => (
              <SuggestionChip
                key={e}
                text={e}
                onClick={() => setEmails((v) => (v.toLowerCase().includes(e) ? v : v.trim() ? `${v.trim()}, ${e}` : e))}
              />
            ))}
            {suggestions.phones.map((p) => (
              <SuggestionChip key={p} text={formatReminderPhone(p)} onClick={() => setPhone(formatReminderPhone(p))} />
            ))}
            {suggestions.names.map((n) => (
              <SuggestionChip key={n} text={n} onClick={() => setPerson(n)} />
            ))}
          </div>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-xs font-semibold text-gray-500">{C.lang}</span>
        <LangToggle
          value={lang}
          onChange={setLang}
          options={[
            { value: "", label: C.langDefault(defaultLang.toUpperCase()) },
            { value: "ru", label: "RU" },
            { value: "ro", label: "RO" },
          ]}
        />
      </div>
      <label className="flex min-h-10 items-center gap-2 text-sm text-gray-700 md:min-h-0">
        <input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} className="h-4 w-4" />
        {C.paused}
      </label>
      {paused ? (
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={C.pauseReason} aria-label={C.pauseReason} className="h-10 md:h-9" />
      ) : null}
      {error ? <p className="rounded-md bg-rose-50 px-2 py-1.5 text-xs text-rose-700">{error}</p> : null}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" size="sm" className="h-10 md:h-8" disabled={busy} onClick={() => setEditing(false)}>
          {C.cancel}
        </Button>
        <Button type="button" size="sm" className="h-10 gap-1.5 md:h-8" disabled={busy} onClick={save}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          {C.save}
        </Button>
      </div>
    </div>
  ) : (
    <div className="space-y-1 text-sm">
      {hasAny ? (
        <>
          {contact!.emails.length ? (
            <div className="flex items-start gap-1.5 break-all text-gray-800">
              <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
              {contact!.emails.join(", ")}
            </div>
          ) : null}
          {contact!.phone ? (
            <div className="flex items-center gap-1.5 text-gray-800">
              <Phone className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
              {formatReminderPhone(contact!.phone)}
            </div>
          ) : null}
          {contact!.contactName ? <div className="text-gray-600">{contact!.contactName}</div> : null}
          <div className="text-xs text-gray-400">
            {C.lang}: {(contact!.language ?? defaultLang).toUpperCase()}
            {contact!.updatedByName ? ` · ${C.updated(contact!.updatedByName, formatShortDate(contact!.updatedAt))}` : ""}
          </div>
        </>
      ) : (
        <p className="text-gray-500">{C.empty}</p>
      )}
      {contact?.remindersPaused ? (
        <div className="flex items-center gap-1.5 text-xs font-medium text-amber-700">
          <PauseCircle className="h-3.5 w-3.5" aria-hidden />
          {C.pausedBadge}
          {contact.pauseReason ? `: ${contact.pauseReason}` : ""}
        </div>
      ) : null}
      {unsavedHint}
    </div>
  );

  const header = (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-gray-900">{C.title}</h3>
      {canEdit && !editing ? (
        <Button type="button" size="sm" variant="ghost" className="h-9 gap-1 px-2 text-sky-700 md:h-7" onClick={start}>
          <Pencil className="h-3.5 w-3.5" aria-hidden />
          {hasAny || contact ? C.edit : C.add}
        </Button>
      ) : null}
    </div>
  );

  if (bare) {
    return (
      <div id="contacts" className="rounded-lg border border-gray-200 bg-gray-50/60 p-3">
        {header}
        {body}
      </div>
    );
  }
  return (
    <section id="contacts" className="scroll-mt-40 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      {header}
      {body}
    </section>
  );
}

function SuggestionChip({ text, onClick }: { text: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-8 rounded-full bg-white px-2.5 py-1 text-xs text-gray-700 ring-1 ring-gray-200 hover:ring-gray-400"
    >
      + {text}
    </button>
  );
}

function LangToggle<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string }>;
}) {
  return (
    <div className="inline-flex rounded-md ring-1 ring-gray-200" role="group">
      {options.map((o, i) => (
        <button
          key={o.value || "default"}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "min-h-9 px-2.5 text-xs font-medium md:min-h-7",
            i > 0 && "border-l border-gray-200",
            value === o.value ? "bg-gray-900 text-white" : "bg-white text-gray-700 hover:bg-gray-50",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ─── The dialog ─────────────────────────────────────────────────────────────

type Pending = Exclude<ReminderChannel, "email"> | null;

/**
 * «Напомнить об оплате»: the debt recomputed by the server, the overdue invoices, contacts,
 * an editable RU / RO text and the channels. Closes by its button (or Esc) only.
 */
export function ReminderDialog({
  idno,
  name,
  canSend,
  onClose,
  onChanged,
}: {
  idno: string;
  name?: string;
  canSend: boolean;
  onClose: () => void;
  /** After a reminder was recorded or contacts were saved (refresh the lists). */
  onChanged?: () => void;
}) {
  const locale = useLanguageStore((s) => s.locale);
  const L = getReminderLabels(locale);
  const D = L.dialog;
  const money = useMoney(locale);
  const { data, error, mutate } = useSWR<ReminderContextResponse>(reminderApi(idno), fetcher, {
    revalidateOnFocus: false,
  });
  const [lang, setLang] = useState<ReminderLang | null>(null);
  const [text, setText] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<ReminderChannel | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [recentAt, setRecentAt] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useDialogFocus(cardRef, { open: true, busy: busy !== null });
  useEscapeToClose(onClose, { disabled: busy !== null || recentAt !== null });
  useBodyScrollLock(true);
  const canPortal = useSyncExternalStore(subscribeNoop, () => true, () => false);

  const effLang: ReminderLang = lang ?? data?.contact?.language ?? data?.settings.defaultLang ?? "ru";
  const generated = useMemo(
    () =>
      data
        ? buildReminderText({
            lang: effLang,
            facts: data.facts,
            bank: data.bank,
            studio: data.studio,
            senderName: data.senderName,
            contactName: data.contact?.contactName,
          })
        : "",
    [data, effLang],
  );
  // The text follows the figures / language until the admin edits it.
  useEffect(() => {
    if (!dirty) setText(generated);
  }, [generated, dirty]);

  const changed = () => {
    onChanged?.();
  };

  async function post(channel: ReminderChannel, confirmRecent = false): Promise<boolean> {
    if (!data) return false;
    setBusy(channel);
    try {
      const res = await fetch(reminderApi(idno), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel,
          lang: effLang,
          text,
          expected: { balance: data.facts.balance, overdue: data.facts.overdue },
          confirmRecent,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        lastEmailAt?: string;
        email?: { status: string };
      };
      if (res.ok) {
        toast.success(channel === "email" ? (body.email?.status === "logged" ? D.logged : D.sent) : D.recorded);
        await mutate();
        changed();
        return true;
      }
      if (body.error === "recent_email" && body.lastEmailAt) {
        setRecentAt(body.lastEmailAt);
      } else if (body.error === "numbers_changed") {
        setDirty(false);
        await mutate();
        toast.warning(D.changed);
      } else if (body.error === "email_not_configured") {
        toast.error(D.emailOff);
      } else if (body.error === "email_failed") {
        toast.error(D.failed);
      } else if (body.error === "paused") {
        toast.error(D.paused(data.contact?.pauseReason ?? null));
        await mutate();
      } else {
        toast.error(D.error);
      }
      return false;
    } catch {
      toast.error(D.error);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function copyText(): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      textRef.current?.select();
      toast.error(D.copyFailed);
      return false;
    }
  }

  function openWhatsApp() {
    if (!data?.contact?.phone) return;
    window.open(whatsappReminderHref(data.contact.phone, text), "_blank", "noopener,noreferrer");
    setPending("whatsapp");
  }

  async function openViber() {
    if (!data?.contact?.phone) return;
    const ok = await copyText();
    if (ok) toast.success(D.viberCopied);
    window.location.href = viberReminderHref(data.contact.phone);
    setPending("viber");
  }

  async function onCopy() {
    if (await copyText()) {
      toast.success(D.copied);
      setPending("copy");
    }
  }

  const f = data?.facts;
  const contact = data?.contact ?? null;
  const paused = Boolean(contact?.remindersPaused);
  const owes = Boolean(data?.owes);
  const sendBlocked = !canSend || !owes || paused || !text.trim();
  const emailReason = !data
    ? null
    : !data.emailConfigured
      ? D.emailOff
      : !contact?.emails.length
        ? D.noEmail
        : null;
  const phoneReason = contact?.phone ? null : D.noPhone;

  if (!canPortal) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      role="dialog"
      aria-modal
      aria-labelledby="reminder-title"
    >
      <div className="absolute inset-0 z-0 touch-none" aria-hidden />
      <div
        ref={cardRef}
        className="relative z-10 flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-gray-200 bg-white shadow-xl sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <h2 id="reminder-title" className="text-base font-semibold text-gray-900 sm:text-lg">
              {D.title}
            </h2>
            <p className="break-words text-sm text-gray-600">
              {f?.name ?? name ?? idno} <span className="text-gray-400">· IDNO {idno}</span>
            </p>
          </div>
          <Button type="button" variant="ghost" size="sm" className="h-10 w-10 shrink-0 p-0" onClick={onClose} aria-label={D.close} disabled={busy !== null}>
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          {error && !data ? <p className="text-sm text-rose-700">{D.loadError}</p> : null}
          {!data && !error ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
            </div>
          ) : null}
          {data && f ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-gray-200 px-3 py-2">
                  <div className="text-xs text-gray-500">{D.balance}</div>
                  <div className="text-lg font-semibold tabular-nums text-amber-700">{money(f.balance)}</div>
                </div>
                <div className="rounded-lg border border-gray-200 px-3 py-2">
                  <div className="text-xs text-gray-500">{D.overdue}</div>
                  <div className={cn("text-lg font-semibold tabular-nums", f.overdue > 0.005 ? "text-rose-700" : "text-gray-400")}>
                    {money(f.overdue)}
                  </div>
                </div>
              </div>

              {!owes ? <p className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600">{D.nothingOwed}</p> : null}

              {owes && f.invoices.length === 0 ? <p className="text-sm text-gray-500">{D.noOverdue}</p> : null}
              {f.invoices.length > 0 ? (
                <div>
                  <h3 className="mb-1 text-sm font-semibold text-gray-900">{D.invoices}</h3>
                  <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
                    {f.invoices.map((i, k) => (
                      <li key={`${i.document ?? "o"}-${i.date}-${k}`} className="flex items-start justify-between gap-3 px-3 py-2">
                        <span className="min-w-0">
                          <span className="block font-medium text-gray-900">{i.opening ? D.opening : i.document ?? "—"}</span>
                          <span className="block text-xs text-gray-500">{day(i.date)}</span>
                          <InvoiceSignChip mark={i} labels={getBookkeepingLabels(locale).debtSplit} className="mt-0.5" />
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block whitespace-nowrap font-semibold tabular-nums text-gray-900">
                            {Math.round(i.remainder * 100) < Math.round(i.amount * 100)
                              ? D.leftOf(money(i.remainder), money(i.amount))
                              : money(i.remainder)}
                          </span>
                          {i.daysOverdue !== null ? (
                            <span className="block whitespace-nowrap text-xs font-medium text-rose-700">
                              {D.colLate}: {D.lateDays(i.daysOverdue)}
                            </span>
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {f.notDue.count > 0 ? <p className="mt-1 text-xs text-gray-500">{D.notDue(f.notDue.count, money(f.notDue.total))}</p> : null}
                </div>
              ) : null}

              <ReminderContactsBlock
                bare
                idno={idno}
                contact={contact}
                suggestions={data.suggestions}
                defaultLang={data.settings.defaultLang}
                canEdit={canSend}
                onSaved={async () => {
                  await mutate();
                  changed();
                }}
              />

              {canSend && owes ? (
                <div>
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="reminder-text" className="text-sm font-semibold text-gray-900">
                      {D.text}
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-gray-500">{D.lang}</span>
                      <LangToggle<ReminderLang>
                        value={effLang}
                        onChange={(v) => {
                          setLang(v);
                          setDirty(false);
                        }}
                        options={[
                          { value: "ru", label: "RU" },
                          { value: "ro", label: "RO" },
                        ]}
                      />
                    </div>
                  </div>
                  <textarea
                    id="reminder-text"
                    ref={textRef}
                    value={text}
                    maxLength={4000}
                    onChange={(e) => {
                      setText(e.target.value);
                      setDirty(true);
                    }}
                    rows={12}
                    className="block w-full resize-y rounded-md border border-gray-200 bg-white px-3 py-2 font-sans text-sm leading-relaxed text-gray-900 shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-950"
                  />
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
                    <span>{D.textHint}</span>
                    {dirty ? (
                      <button type="button" className="min-h-9 text-sky-700 hover:underline md:min-h-0" onClick={() => setDirty(false)}>
                        {D.reset}
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {!canSend ? <p className="text-sm text-gray-500">{D.readOnly}</p> : null}
              {canSend && paused ? (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{D.paused(contact?.pauseReason ?? null)}</p>
              ) : null}

              {data.history.length > 0 ? (
                <div>
                  <h3 className="mb-1 text-sm font-semibold text-gray-900">{D.history}</h3>
                  <ul className="space-y-0.5 text-xs text-gray-600">
                    {data.history.map((h) => (
                      <li key={h.at}>
                        {formatShortDate(h.at)} {chisinauTime(h.at, locale)} · {L.channels[h.channel]}
                        {h.recipients.length ? ` · ${h.recipients.join(", ")}` : ""}
                        {h.by ? ` · ${h.by}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          ) : null}
        </div>

        {data && canSend && owes && !paused ? (
          <div className="border-t border-gray-100 px-4 py-3 sm:px-6">
            {pending ? (
              <div className="space-y-2" role="group" aria-live="polite">
                <p className="text-sm font-semibold text-gray-900">
                  {pending === "copy" ? D.confirmCopyTitle : D.confirmTitle(L.channels[pending])}
                </p>
                <p className="text-xs text-gray-500">{D.confirmHint(data.settings.intervalDays)}</p>
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button type="button" variant="outline" className="h-11 md:h-9" disabled={busy !== null} onClick={() => setPending(null)}>
                    {D.confirmNo}
                  </Button>
                  <Button
                    type="button"
                    className="h-11 gap-1.5 md:h-9"
                    disabled={busy !== null}
                    onClick={async () => {
                      if (await post(pending)) setPending(null);
                    }}
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                    {D.confirmYes}
                  </Button>
                </div>
              </div>
            ) : (
              <>
                {!emailReason && contact?.emails.length ? (
                  <p className="mb-2 text-xs text-gray-500">
                    {D.emailTo(contact.emails.join(", "), day(data.actPeriod.from), day(data.actPeriod.to))}
                  </p>
                ) : null}
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
                  <Button
                    type="button"
                    className="col-span-2 h-11 gap-1.5 sm:col-span-1 md:h-9"
                    disabled={sendBlocked || Boolean(emailReason) || busy !== null}
                    title={emailReason ?? undefined}
                    onClick={() => void post("email")}
                  >
                    {busy === "email" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Mail className="h-4 w-4" aria-hidden />}
                    {D.sendEmail}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 gap-1.5 md:h-9"
                    disabled={sendBlocked || Boolean(phoneReason) || busy !== null}
                    title={phoneReason ?? undefined}
                    onClick={openWhatsApp}
                  >
                    <MessageCircle className="h-4 w-4 text-emerald-600" aria-hidden />
                    {D.whatsapp}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 gap-1.5 md:h-9"
                    disabled={sendBlocked || Boolean(phoneReason) || busy !== null}
                    title={phoneReason ?? undefined}
                    onClick={() => void openViber()}
                  >
                    <MessageCircle className="h-4 w-4 text-violet-600" aria-hidden />
                    {D.viber}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="col-span-2 h-11 gap-1.5 sm:col-span-1 md:h-9"
                    disabled={sendBlocked || busy !== null}
                    onClick={() => void onCopy()}
                  >
                    <Copy className="h-4 w-4" aria-hidden />
                    {D.copy}
                  </Button>
                </div>
                {emailReason || phoneReason ? (
                  <p className="mt-2 text-xs text-gray-500">{[emailReason, phoneReason].filter(Boolean).join(" · ")}</p>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </div>

      <AdminConfirmDialog
        open={recentAt !== null}
        title={D.recentTitle}
        description={recentAt ? D.recentText(chisinauTime(recentAt, locale)) : ""}
        confirmLabel={D.recentYes}
        cancelLabel={L.contacts.cancel}
        confirmVariant="default"
        tone="neutral"
        initialFocus="cancel"
        busy={busy === "email"}
        onClose={() => setRecentAt(null)}
        onConfirm={async () => {
          await post("email", true);
          setRecentAt(null);
        }}
      />
    </div>,
    document.body,
  );
}

/** «Напомнить» button that opens the dialog (row actions, firm card). */
export function RemindButton({
  label,
  onClick,
  compact = false,
  className,
}: {
  label: string;
  onClick: () => void;
  compact?: boolean;
  className?: string;
}) {
  return compact ? (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className={cn("h-8 w-8 p-0 text-gray-400 hover:text-gray-800", className)}
      title={label}
      aria-label={label}
      onClick={onClick}
    >
      <BellRing className="h-4 w-4" />
    </Button>
  ) : (
    <Button type="button" size="sm" variant="outline" className={cn("h-10 gap-1.5 md:h-9", className)} onClick={onClick}>
      <BellRing className="h-4 w-4" />
      {label}
    </Button>
  );
}

export type { ReminderLabels };

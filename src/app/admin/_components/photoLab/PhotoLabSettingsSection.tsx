"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_EMAIL_COPIES } from "@/lib/photoLab/labEmail";
import { useLanguageStore } from "@/stores/useLanguageStore";

interface LabSettings {
  email: string;
  /** As typed: comma separated. */
  emailCopies: string;
  subject: string;
  message: string;
}

type SavedSettings = Omit<LabSettings, "emailCopies"> & { emailCopies: string[] };
const editable = (s: SavedSettings): LabSettings => ({ ...s, emailCopies: s.emailCopies.join(", ") });

/**
 * Settings «Фотолаборатория»: where the archive link goes and the e-mail's
 * words. Saved by its own button (it lives inside the big settings form).
 */
export default function PhotoLabSettingsSection() {
  const { t } = useLanguageStore();
  const l = t.photoLab;
  const [value, setValue] = useState<LabSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/photo-lab/settings", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<SavedSettings>) : null))
      .then((d) => {
        if (alive && d) setValue(editable(d));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!value) return null;
  const set = (patch: Partial<LabSettings>): void => {
    setValue({ ...value, ...patch });
    setResult(null);
  };
  const save = async (): Promise<void> => {
    setSaving(true);
    const res = await fetch("/api/admin/photo-lab/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    }).catch(() => null);
    if (res?.ok) {
      setValue(editable((await res.json()) as SavedSettings));
      setResult({ ok: true, text: l.settingsSaved });
    } else {
      const body = res?.status === 400 ? ((await res.json().catch(() => null)) as { error?: string; value?: string } | null) : null;
      const text =
        body?.error === "bad_copy"
          ? l.settingsBadCopy(body.value ?? "")
          : body?.error === "too_many_copies"
            ? l.settingsTooManyCopies(MAX_EMAIL_COPIES)
            : res?.status === 400
              ? l.settingsBadEmail
              : l.error(null);
      setResult({ ok: false, text });
    }
    setSaving(false);
  };
  // Enter must save this section, not submit the company profile around it.
  const onEnter = (e: KeyboardEvent): void => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    void save();
  };

  return (
    <section id="photo-lab" data-testid="photo-lab-settings" className="scroll-mt-32 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-gray-500">{l.settingsTitle}</h2>
      <p className="mb-3 text-sm text-gray-600">{l.settingsHint}</p>
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="font-medium text-gray-700">{l.settingsEmail}</span>
          <Input type="email" autoComplete="off" value={value.email} maxLength={200} onChange={(e) => set({ email: e.target.value })} onKeyDown={onEnter} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-medium text-gray-700">{l.settingsSubject}</span>
          <Input value={value.subject} maxLength={150} onChange={(e) => set({ subject: e.target.value })} onKeyDown={onEnter} />
          <span className="text-xs text-gray-500">{l.settingsSubjectHint}</span>
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2">
          <span className="font-medium text-gray-700">{l.settingsCopies}</span>
          <Input
            autoComplete="off"
            inputMode="email"
            data-testid="photo-lab-copies"
            value={value.emailCopies}
            maxLength={2000}
            onChange={(e) => set({ emailCopies: e.target.value })}
            onKeyDown={onEnter}
          />
          <span className="text-xs text-gray-500">{l.settingsCopiesHint(MAX_EMAIL_COPIES)}</span>
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2">
          <span className="font-medium text-gray-700">{l.settingsMessage}</span>
          <textarea
            value={value.message}
            maxLength={2000}
            rows={4}
            onChange={(e) => set({ message: e.target.value })}
            className="w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-950"
          />
          <span className="text-xs text-gray-500">{l.settingsMessageHint}</span>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={() => void save()} disabled={saving}>
          {l.save}
        </Button>
        {result ? (
          <span role="status" className={result.ok ? "text-sm text-emerald-700" : "text-sm text-red-700"}>
            {result.text}
          </span>
        ) : null}
      </div>
    </section>
  );
}

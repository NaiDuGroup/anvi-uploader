"use client";

import { useMemo } from "react";
import { measureText } from "@/lib/studio/fonts";
import { constructorT } from "@/lib/studio/i18n.constructor";
import { studioStartT, type StudioStartKey } from "@/lib/studio/i18n.start";
import { notShown, withKeptName } from "@/lib/studio/keptName";
import type { StudioSlot } from "@/lib/studio/personalise";
import type { StudioEditorApi } from "./StudioApp";
import { useStudioHost } from "./StudioHost";

// Flyer-only fields (headline, body…) never reach «Personalizează» (flyers have their own short edit): shown as «Text N».
export const FIELD_LABEL: Partial<Record<Exclude<Extract<StudioSlot, { kind: "text" }>["field"], "text">, StudioStartKey>> = {
  name: "slotName",
  title: "slotTitle",
  company: "slotCompany",
  phone: "slotPhone",
  email: "slotEmail",
  site: "slotSite",
  address: "slotAddress",
  date: "slotDate",
};

/** What the customer typed and this design has no place for; on a walk-in page the name is one tap away where there is room. */
export function StudioKeptNote({ api }: { api: StudioEditorApi }) {
  const host = useStudioHost();
  const ts = studioStartT(api.lang);
  const { doc, specs, productColor } = api;
  const inHost: boolean = host != null;
  const { left, added } = useMemo(() => {
    const missing = notShown(doc);
    const spec = specs.find((x) => x.id === doc.surfaces[0]?.id);
    return { left: missing, added: inHost && spec && missing.some((x) => x.key === "name") ? withKeptName(doc, spec, measureText, productColor) : null };
  }, [doc, specs, productColor, inHost]);
  if (left.length === 0) return null;
  return (
    <div role="status" className={host ? "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-[#faf3dc] px-3 py-2 text-sm font-semibold text-[#7a6512]" : "text-sm font-semibold text-(--muted)"} data-studio-kept>
      <span>{ts(doc.templateId ? "keptNoRoom" : "keptNotPrinted", { what: left.map((x) => `${ts(FIELD_LABEL[x.key as keyof typeof FIELD_LABEL] ?? "slotName")}: ${x.value}`).join(" · ") })}</span>
      {added ? (
        <button type="button" data-studio-add-name onClick={() => api.setDoc(added)} className="min-h-11 rounded-lg font-extrabold underline">
          {constructorT(api.lang)("addName")}
        </button>
      ) : null}
    </div>
  );
}

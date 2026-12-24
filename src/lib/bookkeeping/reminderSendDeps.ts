/** Real I/O behind `sendDebtReminder` (Prisma, settlements, act PDF, e-mail, journal). Server only. */
import { emailProviderConfigured, sendEmail } from "@/lib/email/send";
import { writeAudit } from "@/lib/settlements/audit";
import { renderSettlementActFor } from "@/lib/settlements/actRender";
import { loadCutoverSettings } from "@/lib/settlements/cutoverLoad";
import { dayKeyOf } from "@/lib/shop/report/period";
import {
  loadContact,
  loadLastEmailAt,
  loadReminderFacts,
  loadReminderParties,
  loadReminderSettings,
} from "./reminderLoad";
import type { SendReminderDeps } from "./reminderSend";

export function reminderSendDeps(): SendReminderDeps {
  return {
    loadFacts: loadReminderFacts,
    loadContact,
    loadLastEmailAt,
    loadSettings: loadReminderSettings,
    loadParties: loadReminderParties,
    actPeriod: async (now) => ({ from: (await loadCutoverSettings()).startDate, to: dayKeyOf(now) }),
    renderAct: (idno, period, lang) => renderSettlementActFor(idno, period, lang),
    emailConfigured: () => emailProviderConfigured(),
    sendEmail: (mail) => sendEmail(mail),
    writeAudit: (actor, entry) => writeAudit(actor, entry),
  };
}

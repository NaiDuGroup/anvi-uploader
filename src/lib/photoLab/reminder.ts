import { adminPublicOrigin } from "@/lib/notify/staffAlerts";
import { sendTelegram } from "@/lib/notify/telegram";
import { prisma } from "@/lib/prisma";
import { dayKeyOf } from "@/lib/shop/report/period";
import { chisinauMinutes, LAB_REMINDER_MINUTES } from "./labDates";
import { labQueueCounts } from "./labPageData";

/**
 * 17:00 in Chisinau: photos still wait, the lab takes files until 17:10. The
 * cron runs at 14:00 and 15:00 UTC (summer and winter time); one of the two is
 * 17:00 here, and `remindedDay` keeps it to one message a day.
 */
export async function remindAboutLabQueue(now: Date = new Date(), send: typeof sendTelegram = sendTelegram): Promise<"sent" | "not_now" | "empty" | "already" | "failed"> {
  const minutes = chisinauMinutes(now);
  if (minutes < LAB_REMINDER_MINUTES || minutes >= LAB_REMINDER_MINUTES + 60) return "not_now";
  const counts = await labQueueCounts();
  if (counts.photos === 0) return "empty";
  const day = dayKeyOf(now);
  await prisma.photoLabSettings.createMany({ data: { id: "default" }, skipDuplicates: true });
  const mine = await prisma.photoLabSettings.updateMany({
    where: { id: "default", OR: [{ remindedDay: null }, { remindedDay: { not: day } }] },
    data: { remindedDay: day },
  });
  if (mine.count === 0) return "already";
  const res = await send(
    `📷 <b>Фото ждут отправки в лабораторию</b>\nЗаказов: ${counts.orders}, фото: ${counts.photos}. Лаборатория принимает файлы до 17:10.\n${adminPublicOrigin()}/admin/photo-lab`,
  );
  return res.status === "failed" ? "failed" : "sent";
}

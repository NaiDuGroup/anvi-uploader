import { redirect } from "next/navigation";
import PhotoLabPageClient from "@/app/admin/_components/photoLab/PhotoLabPageClient";
import { getSessionUser } from "@/lib/auth";
import { fetchLabPage } from "@/lib/photoLab/labPageData";
import { canUsePhotoLab, isSuperAdmin } from "@/lib/roles";

export const dynamic = "force-dynamic";

export default async function PhotoLabPage() {
  const user = await getSessionUser();
  if (!user) redirect("/admin/login");
  if (!canUsePhotoLab(user.role)) redirect("/admin/orders");
  return <PhotoLabPageClient initial={await fetchLabPage()} canOpenSettings={isSuperAdmin(user.role)} />;
}

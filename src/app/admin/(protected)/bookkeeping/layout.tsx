import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { canViewBookkeeping } from "@/lib/roles";
import BookkeepingLayoutClient from "../../_components/BookkeepingLayoutClient";

export default async function BookkeepingLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await getBookkeepingSessionUser();
  if (!user) redirect("/admin/login");
  if (!canViewBookkeeping(user.role)) redirect("/admin/orders");

  return <BookkeepingLayoutClient role={user.role}>{children}</BookkeepingLayoutClient>;
}

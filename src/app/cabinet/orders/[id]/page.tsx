import { redirect } from "next/navigation";
import { getCustomerSessionUser } from "@/lib/auth";
import { mergedIntoOrder } from "@/lib/orderMerge/orderMergeLookup";
import CabinetShell from "../../_components/CabinetShell";
import OrderDetailClient from "./OrderDetailClient";

export default async function CabinetOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCustomerSessionUser();
  if (!user) redirect("/cabinet/login");
  const sc = user.studioCustomer!;
  // The studio merged it into another order of the same client: old links open that one.
  const kept = await mergedIntoOrder({ id });
  if (kept && kept.clientId === sc.id) redirect(`/cabinet/orders/${kept.id}`);
  return (
    <CabinetShell
      user={{
        name: user.name,
        displayName: user.displayName,
        isDealer: sc.isDealer,
      }}
    >
      <OrderDetailClient orderId={id} />
    </CabinetShell>
  );
}

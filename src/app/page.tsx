import { TurnstileScope } from "@/components/turnstile/TurnstileScope";
import { resolveCompanyLogoImgSrc } from "@/lib/companyLogoShared";
import { getOrCreateCompanyProfile, getShowPublicCabinetLoginCta } from "@/lib/invoice/companyProfile";
import { walkInMousePadAvailable } from "@/lib/puzzle/walkInProduct";
import { redirect } from "next/navigation";
import { getCustomerSessionUser } from "@/lib/auth";
import { toOrderContactInfo } from "@/lib/studioInfo/orderContact";
import { resolveStudioInfo } from "@/lib/studioInfo/studioInfo";
import { ChunkRescue } from "@/components/ChunkRescue";
import HomePageClient from "./HomePageClient";

export const dynamic = "force-dynamic";

export default async function Page() {
  // Logged-in customers order from their cabinet (more products, dealer wizard).
  if (await getCustomerSessionUser()) redirect("/cabinet/orders/new");

  const [showPublicCabinetLoginCta, profile, mousePad] = await Promise.all([
    getShowPublicCabinetLoginCta(),
    getOrCreateCompanyProfile(),
    walkInMousePadAvailable(),
  ]);
  const companyLogoSrc = resolveCompanyLogoImgSrc(profile.logoPath);
  return (
    <>
      <ChunkRescue />
      <HomePageClient
        showPublicCabinetLoginCta={showPublicCabinetLoginCta}
        mousePad={mousePad}
        companyLogoSrc={companyLogoSrc}
        contactInfo={toOrderContactInfo(resolveStudioInfo(profile.studioInfo))}
      />
      <TurnstileScope action="upload" />
    </>
  );
}

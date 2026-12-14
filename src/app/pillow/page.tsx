import { TurnstileScope } from "@/components/turnstile/TurnstileScope";
import { WalkInProductPage } from "@/components/walkIn/WalkInProductPage";
import { getOrCreateCompanyProfile, getShowPublicCabinetLoginCta } from "@/lib/invoice/companyProfile";
import { toOrderContactInfo } from "@/lib/studioInfo/orderContact";
import { resolveStudioInfo } from "@/lib/studioInfo/studioInfo";
import { loadWalkInPillow } from "@/lib/pillow/walkInProduct";

export const dynamic = "force-dynamic";

export default async function PillowPage() {
  const [showPublicCabinetLoginCta, profile, products] = await Promise.all([
    getShowPublicCabinetLoginCta(),
    getOrCreateCompanyProfile(),
    loadWalkInPillow(),
  ]);
  return (
    <>
      <WalkInProductPage
        kind="pillow"
        products={products}
        showPublicCabinetLoginCta={showPublicCabinetLoginCta}
        contactInfo={toOrderContactInfo(resolveStudioInfo(profile.studioInfo))}
      />
      <TurnstileScope action="upload" />
    </>
  );
}

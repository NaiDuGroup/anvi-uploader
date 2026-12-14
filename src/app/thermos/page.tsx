import { TurnstileScope } from "@/components/turnstile/TurnstileScope";
import { WalkInProductPage } from "@/components/walkIn/WalkInProductPage";
import { getOrCreateCompanyProfile, getShowPublicCabinetLoginCta } from "@/lib/invoice/companyProfile";
import { toOrderContactInfo } from "@/lib/studioInfo/orderContact";
import { resolveStudioInfo } from "@/lib/studioInfo/studioInfo";
import { loadWalkInThermos } from "@/lib/thermos/walkInProduct";

export const dynamic = "force-dynamic";

export default async function ThermosPage() {
  const [showPublicCabinetLoginCta, profile, products] = await Promise.all([
    getShowPublicCabinetLoginCta(),
    getOrCreateCompanyProfile(),
    loadWalkInThermos(),
  ]);
  return (
    <>
      <WalkInProductPage
        kind="thermos"
        products={products}
        showPublicCabinetLoginCta={showPublicCabinetLoginCta}
        contactInfo={toOrderContactInfo(resolveStudioInfo(profile.studioInfo))}
      />
      <TurnstileScope action="upload" />
    </>
  );
}

import { TurnstileScope } from "@/components/turnstile/TurnstileScope";
import { WalkInConstructor } from "@/components/walkIn/WalkInConstructor";
import { getOrCreateCompanyProfile, getShowPublicCabinetLoginCta } from "@/lib/invoice/companyProfile";
import { toOrderContactInfo } from "@/lib/studioInfo/orderContact";
import { resolveStudioInfo } from "@/lib/studioInfo/studioInfo";
import { loadWalkInMousePad } from "@/lib/puzzle/walkInProduct";

export const dynamic = "force-dynamic";

export default async function MousePadPage() {
  const [showPublicCabinetLoginCta, profile, models] = await Promise.all([
    getShowPublicCabinetLoginCta(),
    getOrCreateCompanyProfile(),
    loadWalkInMousePad(),
  ]);
  return (
    <>
      <WalkInConstructor
        kind="mousepad"
        models={models}
        showPublicCabinetLoginCta={showPublicCabinetLoginCta}
        contactInfo={toOrderContactInfo(resolveStudioInfo(profile.studioInfo))}
      />
      <TurnstileScope action="upload" />
    </>
  );
}

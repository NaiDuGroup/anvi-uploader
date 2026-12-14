import { TurnstileScope } from "@/components/turnstile/TurnstileScope";
import { WalkInConstructor } from "@/components/walkIn/WalkInConstructor";
import { getOrCreateCompanyProfile, getShowPublicCabinetLoginCta } from "@/lib/invoice/companyProfile";
import { toOrderContactInfo } from "@/lib/studioInfo/orderContact";
import { resolveStudioInfo } from "@/lib/studioInfo/studioInfo";
import { loadWalkInModels } from "@/lib/walkIn/loadWalkInModels";

export const dynamic = "force-dynamic";

export default async function NotebookPage() {
  const [showPublicCabinetLoginCta, profile, models] = await Promise.all([
    getShowPublicCabinetLoginCta(),
    getOrCreateCompanyProfile(),
    loadWalkInModels("notebook"),
  ]);
  return (
    <>
      <WalkInConstructor
        kind="notebook"
        models={models}
        showPublicCabinetLoginCta={showPublicCabinetLoginCta}
        contactInfo={toOrderContactInfo(resolveStudioInfo(profile.studioInfo))}
      />
      <TurnstileScope action="upload" />
    </>
  );
}

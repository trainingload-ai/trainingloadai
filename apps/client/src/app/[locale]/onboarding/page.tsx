import { RequireSignedIn } from "@/components/auth/RequireSignedIn";
import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { ONBOARDING_INTL_PATHS } from "@/i18n/route-messages";
import { OnboardingPageClient } from "./OnboardingPageClient";

export default function OnboardingPage() {
  return (
    <RouteIntlProvider paths={ONBOARDING_INTL_PATHS}>
      <RequireSignedIn>
        <OnboardingPageClient />
      </RequireSignedIn>
    </RouteIntlProvider>
  );
}

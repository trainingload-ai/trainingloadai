import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { OAUTH_POPUP_COMPLETE_INTL_PATHS } from "@/i18n/route-messages";
import { OAuthPopupCompleteClient } from "./OAuthPopupCompleteClient";

export default function OAuthPopupCompletePage() {
  return (
    <RouteIntlProvider paths={OAUTH_POPUP_COMPLETE_INTL_PATHS}>
      <OAuthPopupCompleteClient />
    </RouteIntlProvider>
  );
}

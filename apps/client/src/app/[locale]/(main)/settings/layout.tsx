import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { SETTINGS_INTL_PATHS } from "@/i18n/route-messages";

export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteIntlProvider paths={SETTINGS_INTL_PATHS}>
      {children}
    </RouteIntlProvider>
  );
}

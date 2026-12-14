import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { POWER_INTL_PATHS } from "@/i18n/route-messages";

export default function PowerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteIntlProvider paths={POWER_INTL_PATHS}>{children}</RouteIntlProvider>
  );
}

import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { HEALTH_INTL_PATHS } from "@/i18n/route-messages";

export default function HealthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteIntlProvider paths={HEALTH_INTL_PATHS}>{children}</RouteIntlProvider>
  );
}

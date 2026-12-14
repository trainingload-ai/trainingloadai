import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { METRICS_INTL_PATHS } from "@/i18n/route-messages";

export default function MetricsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteIntlProvider paths={METRICS_INTL_PATHS}>{children}</RouteIntlProvider>
  );
}

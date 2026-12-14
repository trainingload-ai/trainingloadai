import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { ACTIVITIES_STATS_INTL_PATHS } from "@/i18n/route-messages";

export default function ActivitiesStatsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteIntlProvider paths={ACTIVITIES_STATS_INTL_PATHS}>
      {children}
    </RouteIntlProvider>
  );
}

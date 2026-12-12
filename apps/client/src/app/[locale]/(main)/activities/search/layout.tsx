import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { ACTIVITIES_SEARCH_INTL_PATHS } from "@/i18n/route-messages";

export default function ActivitiesSearchLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteIntlProvider paths={ACTIVITIES_SEARCH_INTL_PATHS}>
      {children}
    </RouteIntlProvider>
  );
}

import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { COMPETITIONS_INTL_PATHS } from "@/i18n/route-messages";

export default function CompetitionsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteIntlProvider paths={COMPETITIONS_INTL_PATHS}>
      {children}
    </RouteIntlProvider>
  );
}

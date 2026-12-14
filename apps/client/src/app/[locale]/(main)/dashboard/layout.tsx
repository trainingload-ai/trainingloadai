import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { DASHBOARD_INTL_PATHS } from "@/i18n/route-messages";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteIntlProvider paths={DASHBOARD_INTL_PATHS}>
      {children}
    </RouteIntlProvider>
  );
}

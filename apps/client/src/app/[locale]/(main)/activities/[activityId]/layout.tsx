import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { ACTIVITY_DETAIL_INTL_PATHS } from "@/i18n/route-messages";

export default function ActivityDetailLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteIntlProvider paths={ACTIVITY_DETAIL_INTL_PATHS}>
      {children}
    </RouteIntlProvider>
  );
}

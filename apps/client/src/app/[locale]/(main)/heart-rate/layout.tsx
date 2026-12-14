import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { HEART_RATE_INTL_PATHS } from "@/i18n/route-messages";

export default function HeartRateLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteIntlProvider paths={HEART_RATE_INTL_PATHS}>
      {children}
    </RouteIntlProvider>
  );
}

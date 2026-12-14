import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { PACE_INTL_PATHS } from "@/i18n/route-messages";

export default function PaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteIntlProvider paths={PACE_INTL_PATHS}>{children}</RouteIntlProvider>
  );
}

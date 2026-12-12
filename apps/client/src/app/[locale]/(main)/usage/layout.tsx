import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { USAGE_INTL_PATHS } from "@/i18n/route-messages";

export default function UsageLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteIntlProvider paths={USAGE_INTL_PATHS}>{children}</RouteIntlProvider>
  );
}

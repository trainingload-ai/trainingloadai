import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { PLANS_INTL_PATHS } from "@/i18n/route-messages";

export default function PlansLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteIntlProvider paths={PLANS_INTL_PATHS}>{children}</RouteIntlProvider>
  );
}

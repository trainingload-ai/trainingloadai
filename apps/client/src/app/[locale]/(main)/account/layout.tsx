import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { ACCOUNT_INTL_PATHS } from "@/i18n/route-messages";

export default function AccountLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteIntlProvider paths={ACCOUNT_INTL_PATHS}>{children}</RouteIntlProvider>
  );
}

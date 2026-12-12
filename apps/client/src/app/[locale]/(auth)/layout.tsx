import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { AUTH_INTL_PATHS } from "@/i18n/route-messages";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <RouteIntlProvider paths={AUTH_INTL_PATHS}>{children}</RouteIntlProvider>;
}

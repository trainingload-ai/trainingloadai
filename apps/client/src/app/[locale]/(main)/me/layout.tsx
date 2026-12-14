import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { ME_INTL_PATHS } from "@/i18n/route-messages";

export default function MeLayout({ children }: { children: React.ReactNode }) {
  return <RouteIntlProvider paths={ME_INTL_PATHS}>{children}</RouteIntlProvider>;
}

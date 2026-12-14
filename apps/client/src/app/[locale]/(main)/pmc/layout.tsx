import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { PMC_INTL_PATHS } from "@/i18n/route-messages";

export default function PmcLayout({ children }: { children: React.ReactNode }) {
  return (
    <RouteIntlProvider paths={PMC_INTL_PATHS}>{children}</RouteIntlProvider>
  );
}

import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { DAY_INTL_PATHS } from "@/i18n/route-messages";

export default function DayLayout({ children }: { children: React.ReactNode }) {
  return (
    <RouteIntlProvider paths={DAY_INTL_PATHS}>{children}</RouteIntlProvider>
  );
}

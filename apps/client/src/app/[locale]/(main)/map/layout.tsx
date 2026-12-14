import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { MAP_INTL_PATHS } from "@/i18n/route-messages";

/**
 * Full-bleed container for the map route; width/padding escape is handled in
 * MainContentContainer by pathname.
 */
export default function MapLayout({ children }: { children: React.ReactNode }) {
  return (
    <RouteIntlProvider paths={MAP_INTL_PATHS}>
      <div className="h-full min-h-0 w-full overflow-hidden">{children}</div>
    </RouteIntlProvider>
  );
}

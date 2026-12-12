import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { CALENDAR_INTL_PATHS } from "@/i18n/route-messages";

const CalendarLayout = async ({ children }: { children: React.ReactNode }) => {
  return (
    <RouteIntlProvider paths={CALENDAR_INTL_PATHS}>
      <div className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden">
        {children}
      </div>
    </RouteIntlProvider>
  );
};

export default CalendarLayout;

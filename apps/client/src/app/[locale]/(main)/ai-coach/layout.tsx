import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { AI_COACH_INTL_PATHS } from "@/i18n/route-messages";
import { AiCoachMainScrollLock } from "./main-scroll-lock";

/**
 * AI Coach route layout.
 *
 * - Shares top bar and sidebar with `(main)/layout.tsx`
 * - Locks outer main scrolling so only the message list scrolls
 */
export default function AiCoachLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteIntlProvider paths={AI_COACH_INTL_PATHS}>
      <AiCoachMainScrollLock>
        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden px-safe-or-0 pb-safe sm:mx-0">
          {children}
        </div>
      </AiCoachMainScrollLock>
    </RouteIntlProvider>
  );
}

// Keep `(auth)/layout` on an isolated client-boundary provider aliased as
// RouteIntlProvider so `(main)/layout` chunks never leak into `/login` or `/setup`.
import { AuthRouteIntlProvider as RouteIntlProvider } from "./AuthRouteIntlProvider";
import { AUTH_INTL_PATHS } from "@/i18n/route-messages";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <RouteIntlProvider paths={AUTH_INTL_PATHS}>{children}</RouteIntlProvider>;
}

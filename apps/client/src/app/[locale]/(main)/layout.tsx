import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { hasLocale } from "next-intl";
import { getLocale } from "next-intl/server";
import { MainAppShell } from "@/components/layout/MainAppShell";
import { RequireSignedIn } from "@/components/auth/RequireSignedIn";
import { ServerSessionProvider } from "@/components/auth/ServerSessionProvider";
import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
import { PublicDemoProvider } from "@/public-demo/public-demo-provider";
import { isPublicDemoRequestHeaders } from "@/public-demo/public-demo-runtime";
import { MAIN_SHELL_INTL_PATHS } from "@/i18n/route-messages";
import { routing } from "@/i18n/routing";
import { isSelfHostModeEnabled } from "@/lib/self-host-env";
import { resolveMainLayoutAuth } from "@/server/main-auth-server";

const MainLayout = async ({
  children,
  params,
}: {
  children: React.ReactNode;
  params?: Promise<{ locale?: string }>;
}) => {
  const resolvedParams = params ? await params : undefined;
  const rawLocale = resolvedParams?.locale ?? (await getLocale());
  const locale = hasLocale(routing.locales, rawLocale)
    ? rawLocale
    : routing.defaultLocale;
  const requestHeaders = await headers();
  const isSelfHost = isSelfHostModeEnabled(
    process.env.NEXT_PUBLIC_SELF_HOST_MODE,
  );
  const isPublicDemo = !isSelfHost && isPublicDemoRequestHeaders(requestHeaders);

  const auth = await resolveMainLayoutAuth({
    requestHeaders,
    locale,
    isSelfHost,
    isPublicDemo,
  });

  if (auth.kind === "redirect") {
    redirect(auth.location);
  }

  const initialSession =
    auth.kind === "authenticated" ? auth.initialSession : null;
  const initialPublicDemoMode = auth.kind === "public-demo";
  const initialPublicDemoHasCookie =
    auth.kind === "public-demo" ? auth.hasSessionCookie : false;

  return (
    <RouteIntlProvider paths={MAIN_SHELL_INTL_PATHS}>
      <PublicDemoProvider
        initialPublicDemoMode={initialPublicDemoMode}
        initialPublicDemoHasCookie={initialPublicDemoHasCookie}
      >
        <ServerSessionProvider initialSession={initialSession}>
          <RequireSignedIn>
            <MainAppShell>{children}</MainAppShell>
          </RequireSignedIn>
        </ServerSessionProvider>
      </PublicDemoProvider>
    </RouteIntlProvider>
  );
};

export default MainLayout;

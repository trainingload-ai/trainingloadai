import { getMessages } from "next-intl/server";
import { pickMessages } from "@/i18n/messages";
import { RouteIntlClientProvider } from "./RouteIntlClientProvider";

export async function RouteIntlProvider({
  paths,
  children,
}: {
  paths: readonly string[];
  children: React.ReactNode;
}) {
  const allMessages = await getMessages();
  const routeMessages = pickMessages(allMessages, paths);
  return (
    <RouteIntlClientProvider messages={routeMessages}>
      {children}
    </RouteIntlClientProvider>
  );
}

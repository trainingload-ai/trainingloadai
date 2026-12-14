import { getMessages } from "next-intl/server";
import { pickMessages } from "@/i18n/messages";
import { AuthIntlClientProvider } from "./AuthIntlClientProvider";

export async function AuthRouteIntlProvider({
  paths,
  children,
}: {
  paths: readonly string[];
  children: React.ReactNode;
}) {
  const allMessages = await getMessages();
  const routeMessages = pickMessages(allMessages, paths);
  return (
    <AuthIntlClientProvider messages={routeMessages}>
      {children}
    </AuthIntlClientProvider>
  );
}

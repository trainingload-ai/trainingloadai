import { getMessages } from "next-intl/server";
import { pickMessages } from "@/i18n/messages";
import { HomeIntlClientProvider } from "./HomeIntlClientProvider";

export async function HomeRouteIntlProvider({
  paths,
  children,
}: {
  paths: readonly string[];
  children: React.ReactNode;
}) {
  const allMessages = await getMessages();
  const routeMessages = pickMessages(allMessages, paths);
  return (
    <HomeIntlClientProvider messages={routeMessages}>
      {children}
    </HomeIntlClientProvider>
  );
}

import { useTranslations } from "next-intl";
import { McpHubSkeleton } from "@/components/mcp/McpSkeletons";
import { isSelfHostModeEnabled } from "@/lib/self-host-env";

export default function SettingsMcpLoading() {
  const t = useTranslations("McpHub");
  const deploymentMode = isSelfHostModeEnabled(
    process.env.NEXT_PUBLIC_SELF_HOST_MODE,
  )
    ? "local"
    : "cloud";
  return <McpHubSkeleton deploymentMode={deploymentMode} label={t("loading")} />;
}

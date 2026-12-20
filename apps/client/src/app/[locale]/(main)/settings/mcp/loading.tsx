import { useTranslations } from "next-intl";
import { McpHubSkeleton } from "@/components/mcp/McpSkeletons";

export default function SettingsMcpLoading() {
  const t = useTranslations("McpHub");
  const deploymentMode = process.env.NEXT_PUBLIC_SELF_HOST_MODE
    ? "local"
    : "cloud";
  return <McpHubSkeleton deploymentMode={deploymentMode} label={t("loading")} />;
}

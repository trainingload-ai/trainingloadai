import { McpHubClient } from "@/components/mcp/McpHubClient";
import { resolveMcpEndpoints } from "@/components/mcp/mcp-setup-prompt";

export const dynamic = "force-dynamic";

const RUNTIME_CLIENT_PUBLIC_URL_KEY = "CLIENT_PUBLIC_URL";
const RUNTIME_SELF_HOST_SITE_ADDRESS_KEY = "SELF_HOST_SITE_ADDRESS";
const RUNTIME_APP_URL_ENV_KEY = "NEXT_PUBLIC_APP_URL";
const RUNTIME_API_URL_ENV_KEY = "NEXT_PUBLIC_API_URL";

export default function SettingsMcpPage() {
  const endpoints = resolveMcpEndpoints({
    apiUrl:
      process.env[RUNTIME_CLIENT_PUBLIC_URL_KEY] ||
      process.env[RUNTIME_SELF_HOST_SITE_ADDRESS_KEY] ||
      process.env[RUNTIME_APP_URL_ENV_KEY] ||
      process.env[RUNTIME_API_URL_ENV_KEY],
  });
  return <McpHubClient deploymentMode="local" endpoints={endpoints} />;
}

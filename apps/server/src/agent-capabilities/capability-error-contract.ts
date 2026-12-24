import { memorySettingsUrl, headingInstructions } from './memory-recovery';
import { settingsMcpTokensUrl } from './auth/mcp-access-token.constants';

export type ActionableErrorCategory =
  | 'user_action_required'
  | 'agent_fixable'
  | 'transient_retryable';

export type ActionableErrorContract = {
  category: ActionableErrorCategory;
  agent_next_action: string;
  retryable: boolean;
  user_action_url?: string;
  required_user_steps?: string[];
  retry_after_seconds?: number;
};

/**
 * Maps any MCP / GPT Actions capability or transport error code into a uniform,
 * actionable error contract so external AI agents never hit opaque failures.
 */
export function buildActionableErrorMetadata(
  code: string,
  details?: Record<string, unknown>,
): ActionableErrorContract {
  const settingsUrl =
    typeof details?.settingsUrl === 'string' && details.settingsUrl.trim()
      ? details.settingsUrl.trim()
      : settingsMcpTokensUrl();
  const retryAfterSeconds =
    typeof details?.retryAfterSeconds === 'number' &&
    details.retryAfterSeconds > 0
      ? Math.ceil(details.retryAfterSeconds)
      : undefined;

  switch (code) {
    case 'MEMORY_SECTION_REQUIRED':
      return {
        category: 'user_action_required',
        agent_next_action: 'ask_user_to_prepare_memory_section',
        retryable: false,
        user_action_url: memorySettingsUrl(),
        required_user_steps: [headingInstructions],
      };
    case 'INVALID_TOKEN':
    case 'TOKEN_EXPIRED':
    case 'TOKEN_REVOKED': {
      const isPat = details?.authMethod === 'personal_access_token';
      return {
        category: 'user_action_required',
        agent_next_action: isPat
          ? 'ask_user_to_reissue_personal_token'
          : 'ask_user_to_reconnect_oauth',
        retryable: false,
        user_action_url: settingsUrl,
        required_user_steps: isPat
          ? [
              `Open Trainingload.ai AI Agents settings: ${settingsUrl}`,
              'Create a new personal MCP access token (tl_mcp_...) and update your client Bearer token.',
            ]
          : [
              `Open Trainingload.ai AI Agents settings: ${settingsUrl}`,
              'Reconnect in the original AI client and review the requested access. In Gemini, disconnect the custom app, then select Add or Connect on its saved entry. In Codex, reuse the server name and sign in only if needed.',
              'Verify with an approved read. Never automatically repeat a write.',
            ],
      };
    }
    case 'INSUFFICIENT_SCOPE': {
      const isPat = details?.authMethod === 'personal_access_token';
      const missing = Array.isArray(details?.requiredScopes)
        ? details.requiredScopes.map(String).join(', ')
        : 'required scopes';
      return {
        category: 'user_action_required',
        agent_next_action: isPat
          ? 'ask_user_to_reissue_personal_token'
          : 'request_oauth_step_up_scope',
        retryable: false,
        user_action_url: settingsUrl,
        required_user_steps: isPat
          ? [
              `Open Trainingload.ai AI Agents settings: ${settingsUrl}`,
              `Create a new personal MCP access token with ${missing} enabled and update your client Bearer token.`,
            ]
          : [
              `Approve the additional OAuth scope(s) (${missing}) or manage connected AI apps at ${settingsUrl}.`,
            ],
      };
    }
    case 'CAPABILITY_NOT_AVAILABLE':
    case 'INTEGRATION_DISABLED':
      return {
        category: 'user_action_required',
        agent_next_action: 'ask_user_to_check_account_or_settings',
        retryable: false,
        user_action_url: settingsUrl,
        required_user_steps: [
          `Verify AI Agent API access and account settings at ${settingsUrl}.`,
        ],
      };
    case 'RATE_LIMITED':
      return {
        category: 'transient_retryable',
        agent_next_action: 'wait_and_retry_after_delay',
        retryable: true,
        retry_after_seconds: retryAfterSeconds ?? 60,
      };
    case 'CAPABILITY_BUSY':
    case 'CAPABILITY_TIMEOUT':
    case 'CAPABILITY_CANCELLED':
    case 'TEMPORARILY_UNAVAILABLE':
    case 'CAPABILITY_FAILED':
      return {
        category: 'transient_retryable',
        agent_next_action: 'retry_request_after_short_delay',
        retryable: true,
        retry_after_seconds: retryAfterSeconds ?? 5,
      };
    case 'STALE_PREVIEW':
    case 'KEY_CONFLICT':
    case 'DRAFT_CONFLICT':
    case 'AUTO_EXPORT_CONFLICT':
    case 'MARKER_CONFLICT':
      return {
        category: 'user_action_required',
        agent_next_action:
          code === 'DRAFT_CONFLICT'
            ? 'resolve_active_coach_working_draft_in_app'
            : code === 'AUTO_EXPORT_CONFLICT'
              ? 'wait_for_in_flight_sync_and_preview_again'
              : 'review_current_state_before_a_new_request',
        retryable: false,
        user_action_url: settingsUrl,
      };
    case 'WORKOUT_READ_ONLY_ORIGIN':
      return {
        category: 'agent_fixable',
        agent_next_action:
          'keep_non_external_ai_workouts_read_only_or_create_new_workout',
        retryable: false,
      };
    case 'RESET_REQUIRED':
      return {
        category: 'agent_fixable',
        agent_next_action: 'restart_without_cursor_and_resync_baseline',
        retryable: false,
      };
    case 'CONFLICT':
      return {
        category: 'agent_fixable',
        agent_next_action: 'reload_latest_version_and_retry',
        retryable: false,
      };
    case 'TOOL_NOT_FOUND':
      return {
        category: 'agent_fixable',
        agent_next_action: 'refresh_tools_list_and_check_tool_name',
        retryable: false,
        user_action_url: settingsUrl,
      };
    case 'INVALID_ARGUMENTS':
    case 'NOT_FOUND':
    case 'OUTPUT_BUDGET_EXCEEDED':
    case 'INVALID_CAPABILITY_OUTPUT':
    default:
      return {
        category: 'agent_fixable',
        agent_next_action: 'adjust_arguments_or_scope_and_retry',
        retryable: false,
      };
  }
}

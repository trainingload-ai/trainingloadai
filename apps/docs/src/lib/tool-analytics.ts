import { trackMarketingEvent } from "@/lib/analytics";
import {
  PRODUCT_ANALYTICS_SCHEMA_VERSION,
  type ProductAnalyticsToolId,
  type ToolAppDestination,
  type ToolCtaPlacement,
} from "@shared/product-analytics";

export const TOOL_ANALYTICS_SCHEMA_VERSION = PRODUCT_ANALYTICS_SCHEMA_VERSION;
export type ToolId = ProductAnalyticsToolId;

export type ToolEventName =
  | "tool_input_rejected"
  | "tool_no_result"
  | "tool_viewed"
  | "tool_started"
  | "tool_completed"
  | "tool_failed"
  | "tool_exported"
  | "tool_result_copied"
  | "tool_file_picker_opened"
  | "tool_file_picker_canceled"
  | "tool_file_selected"
  | "tool_file_removed"
  | "tool_visualization_rendered"
  | "tool_visualization_interacted"
  | "tool_ui_interacted"
  | "tool_app_cta_clicked";

export type ToolErrorCode =
  | "file_missing"
  | "file_too_large"
  | "file_type_unsupported"
  | "invalid_input"
  | "invalid_file"
  | "parse_failed"
  | "request_failed"
  | "response_invalid"
  | "export_failed"
  | "clipboard_failed"
  | "worker_unavailable"
  | "unknown";

type SafeToolEventProperties = {
  input_origin?: "example" | "example_edited" | "user";
  engine_version?: string;
  http_status?: number;
  reason_code?: string;
  reason?: string;
  dismiss_reason?: string;
  method_id?: string;
  action?: string;
  duration_ms?: number;
  duration_bucket?: string;
  destination?: ToolAppDestination;
  error_code?: ToolErrorCode;
  error_category?: string;
  export_format?: string;
  export_scope?: string;
  file_extension?: string;
  file_size_mb?: number;
  file_size_bucket?: string;
  input_method?: string;
  input_modality?: string;
  lang?: string;
  locale?: string;
  entry_source?: string;
  tab?: string;
  previous_tab?: string;
  initial_tab?: string;
  open_mode?: string;
  viz_type?: string;
  interaction_type?: string;
  output_format?: string;
  point_count_bucket?: string;
  record_count_bucket?: string;
  message_group_count_bucket?: string;
  question_preset?: string;
  referrer_group?: string;
  renderer?: string;
  sport?: string;
  stage?: string;
  visualization_status?: string;
  source_format?: string;
  status?: string;
  cta_placement?: ToolCtaPlacement;
  cta_source?: string;
  trigger_source?: string;
  warning_source?: string;
  message_group?: string;
  theme_id?: string;
  color_mode?: string;
  view_mode?: string;
  terrain_source?: string;
  relief_bucket?: string;
  aspect_ratio?: string;
  privacy_trim_bucket?: string;
  metric_key?: string;
  metric_count?: number;
  unit_system?: string;
  axis?: string;
  zoom_method?: string;
  reset_source?: string;
  state?: string;
  direction?: string;
  has_handoff_param?: boolean;
  has_existing_file?: boolean;
  preserved_previous_file?: boolean;
  is_reselect?: boolean;
  is_retry?: boolean;
  integrity_passed?: boolean;
  has_decoder_errors?: boolean;
  has_gps?: boolean;
  has_elevation?: boolean;
  has_charts?: boolean;
  has_unknown_data?: boolean;
  is_first_download?: boolean;
  privacy_trim_enabled?: boolean;
  has_matches?: boolean;
  search_cleared?: boolean;
};

/**
 * Canonical Tools event contract for every configured analytics sink.
 * Never include filenames, decoded activity data, health metrics, free-form
 * errors, stacks, or file contents in these properties.
 */
export function trackToolEvent(
  name: ToolEventName,
  toolId: ToolId,
  properties: SafeToolEventProperties = {},
) {
  trackMarketingEvent(name, {
    event_schema_version: TOOL_ANALYTICS_SCHEMA_VERSION,
    tool_id: toolId,
    ...properties,
  });
}

export function elapsedMilliseconds(startedAt: number) {
  return Math.max(0, Math.round(performance.now() - startedAt));
}

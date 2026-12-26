import {
  analyticsPath,
  enumProperties,
  PRODUCT_ANALYTICS_TOOL_IDS,
  TOOL_APP_DESTINATIONS,
  TOOL_CTA_PLACEMENTS,
} from "@shared/product-analytics";
import { safeFitViewerProperties } from "./fit-viewer-telemetry";
import { safeLactateProperties } from "./lactate-telemetry";

const sections = [
  ...PRODUCT_ANALYTICS_TOOL_IDS.map((id) =>
    id.replace("activity_file_converter_", "").replaceAll("_", "-"),
  ),
  "running-times",
  "converter",
  "fit-to-csv",
  "fit-file-repair",
  "combine-fit-files",
  "combine-gpx-files",
  "vdot-training-plan-generator",
  "ironman-training-plan",
];

export const marketingEvents = new Set([
  "$pageview",
  "$pageleave",
  "$exception",
  "download_clicked",
  "marketing_cta_clicked",
  "blog_link_clicked",
  "related_tool_clicked",
  "converter_training_plan_prompt_shown",
  "converter_training_plan_prompt_dismissed",
  "fit_viewer_first_download_prompt_shown",
  "fit_viewer_first_download_prompt_dismissed",
  "home_mcp_feature_click",
  "home_plan_distance_click",
  "home_plan_hub_click",
  "home_public_demo_click",
  "plan_ai_explainer_jump",
  "plan_card_click",
  "plan_catalog_jump",
  "plan_framework_start_click",
  "plan_personalize_click",
  "plan_product_module_click",
  "plan_related_click",
  "plan_schedule_start_click",
  "plan_template_open",
  "plan_table_view",
  "plan_week_view",
  "rpe_guide_click",
  ..."input_rejected no_result viewed started completed failed exported result_copied file_picker_opened file_picker_canceled file_selected file_removed visualization_rendered visualization_interacted ui_interacted app_cta_clicked mode_changed preset_selected shared"
    .split(" ")
    .map((name) => "tool_" + name),
]);
const formats =
  "fit csv tcx gpx json zip zwo png print pdf ics xml erg mrc txt markdown lactate_analysis".split(
    " ",
  );
const choices = {
  tool_id: PRODUCT_ANALYTICS_TOOL_IDS,
  destination: [
    ...TOOL_APP_DESTINATIONS,
    "ios",
    "macos",
    "app",
    "docs",
    "demo",
  ],
  destination_type:
    "article_anchor external_reference internal_blog internal_product product_app".split(
      " ",
    ),
  cta_placement: TOOL_CTA_PLACEMENTS,
  input_origin: ["example", "user", "example_edited"],
  location:
    "carb_loading_footer_cta race_weight_footer_cta sweat_rate_footer_cta hero footer release_banner home ai_section final_secondary tool_hero result_cta related calculator_hero".split(
      " ",
    ),
  input_method:
    "manual picker drop sample handoff file paste csv example".split(" "),
  action:
    "walking_calorie_distance walking_calorie_time walking_calorie_steps walking_calorie_summary walking_calorie_link walking_calorie_chart_png running_calorie_calculator running_calorie_summary running_calorie_share_link running_calorie_print running_calorie_chart_png share_result_card print_result_card copy_zones_table copy_predictions_summary copy_splits_table download_pace_band_png print_pace_band select_file markdown calculate_running_pace calculate_heart_rate_zones calculate_hrmax calculate_lactate_threshold calculate_power_zones calculate_training_load calculate_zone_2 calculate_critical_power calculate_css activity_file analyze auto_convert calculate calculate_tss calculate_vdot calculate_vo2_max combine_fit_files combine_fit_files_sample combine_gpx_files combine_gpx_files_sample convert_file copy copy_link copy_share_link create_fit_course download_fit estimate_cp_file estimate_ftp export_result fit_file_repair fit_file_repair_download fit_file_repair_sample import_file import_intervals import_plan load_example native_share print_opened share_result training_plan_prompt try_example build".split(
      " ",
    ),
  error_code:
    "file_missing file_too_large file_type_unsupported invalid_input invalid_file parse_failed request_failed response_invalid export_failed clipboard_failed worker_unavailable unknown".split(
      " ",
    ),
  stage:
    "clipboard export load reading sample_load selection validation visualization analysis parsing convert conversion review upload".split(
      " ",
    ),
  file_extension: formats,
  output_format: formats,
  source_format: formats,
  export_format: formats,
  status:
    "success failed complete partial unavailable error repaired parsed".split(
      " ",
    ),
};

export function marketingProperties(raw: Record<string, unknown>) {
  const out: Record<string, string | boolean | number> = enumProperties(
    raw,
    choices,
  );
  const page = analyticsPath(raw.page_path, sections);
  if (page) out.page_path = page;
  if (raw.tool_id === "fit_file_viewer")
    Object.assign(out, safeFitViewerProperties(raw));
  if (raw.tool_id === "lactate_curve_calculator")
    Object.assign(out, safeLactateProperties(raw));
  delete out.file_size_mb;
  if (typeof raw.duration_ms === "number" && Number.isFinite(raw.duration_ms))
    out.duration_ms = Math.max(
      0,
      Math.min(300000, Math.round(raw.duration_ms)),
    );
  return out;
}

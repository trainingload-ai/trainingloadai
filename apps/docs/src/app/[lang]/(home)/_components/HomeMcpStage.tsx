"use client";

import { useState } from "react";
import { Check, Copy, ShieldCheck, Terminal } from "lucide-react";
import {
  HOME_MCP_CLIENTS,
  HomeMcpClientGlyph,
} from "./HomeMcpClientIcons";
import { cn } from "@/lib/utils";

const MCP_ENDPOINT = "https://api.trainingload.ai/mcp";
const MCP_SERVER_ID = "trainingloadai";

type ScenarioItem = {
  id: string;
  tabLabel: string;
  prompt: string;
  modeLabel: string;
  requiresApproval?: boolean;
  approvalLabel?: string;
  approvalDetail?: string;
  calls: ReadonlyArray<{ tool: string; summary: string }>;
  result: string;
};

type StageLocaleCopy = {
  copyLabel: string;
  copiedLabel: string;
  clientsLabel: string;
  stageCaptionTitle: string;
  stageCaptionBody: string;
  scenarios: readonly ScenarioItem[];
};

function getStageCopy(lang: string): StageLocaleCopy {
  const normalized = lang.toLowerCase();
  if (normalized.startsWith("zh-hant")) {
    return {
      copyLabel: "複製端點",
      copiedLabel: "已複製",
      clientsLabel: "支援的 MCP 客戶端",
      stageCaptionTitle: "即時工具軌跡與對話寫入閘門",
      stageCaptionBody: "23 個工具預設唯讀，寫入動作須在對話中確認。",
      scenarios: [
        {
          id: "fatigue",
          tabLabel: "負荷複盤",
          prompt: "為什麼這週感覺比上週累？",
          modeLabel: "唯讀",
          calls: [
            { tool: "review_training", summary: "近 7 天負荷 468（+18%）· 狀態 −9" },
            { tool: "get_training_day", summary: "48 小時內安排兩次高強度課表" },
          ],
          result: "短期負荷上升且恢復壓縮，建議保留明日輕鬆跑後再評估。",
        },
        {
          id: "adjust",
          tabLabel: "計畫調整",
          prompt: "把週四間歇課延後一天並預覽課表",
          modeLabel: "寫入閘門",
          requiresApproval: true,
          approvalLabel: "須對話確認",
          approvalDetail: "apply_calendar_change · 週四 → 週五（待確認）",
          calls: [
            { tool: "read_calendar", summary: "定位週四 6 × 3 分鐘閾值間歇" },
            { tool: "preview_workouts", summary: "生成改期預覽與負荷變化" },
          ],
          result: "已備妥改期草案，僅在你明確確認後寫入訓練日曆。",
        },
        {
          id: "trend",
          tabLabel: "體能趨勢",
          prompt: "近 12 週有氧效率有進步嗎？",
          modeLabel: "唯讀",
          calls: [
            { tool: "find_activities", summary: "篩選近 12 週有氧配速跑" },
            { tool: "get_fitness_trends", summary: "有效 VO₂max 49.2 → 51.0" },
          ],
          result: "同心率配速從 4:58/km 進步至 4:46/km，有氧效率穩定提升。",
        },
      ],
    };
  }
  if (normalized.startsWith("zh")) {
    return {
      copyLabel: "复制端点",
      copiedLabel: "已复制",
      clientsLabel: "兼容的 MCP 客户端",
      stageCaptionTitle: "实时工具轨迹与写入确认闸门",
      stageCaptionBody: "23 个工具默认只读，任何写入须先在对话中确认。",
      scenarios: [
        {
          id: "fatigue",
          tabLabel: "负荷复盘",
          prompt: "为什么这周感觉比上周累？",
          modeLabel: "只读",
          calls: [
            { tool: "review_training", summary: "近 7 天负荷 468（+18%）· 状态 −9" },
            { tool: "get_training_day", summary: "48 小时内叠了两节高强度课" },
          ],
          result: "短期负荷抬升叠加恢复压缩，建议保留明日轻松跑后再评估。",
        },
        {
          id: "adjust",
          tabLabel: "计划调整",
          prompt: "把周四间歇课顺延一天并预览课表",
          modeLabel: "写入闸门",
          requiresApproval: true,
          approvalLabel: "须对话确认",
          approvalDetail: "apply_calendar_change · 周四 → 周五（待确认）",
          calls: [
            { tool: "read_calendar", summary: "定位周四 6 × 3 分钟阈值间歇" },
            { tool: "preview_workouts", summary: "生成顺延预览与负荷变化" },
          ],
          result: "已生成课表改期草案，只有你明确确认后才会写入日历。",
        },
        {
          id: "trend",
          tabLabel: "体能趋势",
          prompt: "近 12 周有氧效率有进步吗？",
          modeLabel: "只读",
          calls: [
            { tool: "find_activities", summary: "筛选近 12 周有氧配速跑" },
            { tool: "get_fitness_trends", summary: "有效 VO₂max 49.2 → 51.0" },
          ],
          result: "同心率配速由 4:58/km 提升至 4:46/km，有氧效率持续走高。",
        },
      ],
    };
  }
  if (normalized.startsWith("ja")) {
    return {
      copyLabel: "URLをコピー",
      copiedLabel: "コピー済み",
      clientsLabel: "対応 MCP クライアント",
      stageCaptionTitle: "ツール実行ログと書き込み承認ゲート",
      stageCaptionBody: "23ツールは既定で読み取り専用。書き込みは会話で確認。",
      scenarios: [
        {
          id: "fatigue",
          tabLabel: "負荷レビュー",
          prompt: "今週が先週よりきつく感じる理由は？",
          modeLabel: "読み取り専用",
          calls: [
            { tool: "review_training", summary: "7日間負荷 468（+18%）・フォーム −9" },
            { tool: "get_training_day", summary: "48時間以内に高強度2セッション" },
          ],
          result: "短期負荷の上昇と回復不足が要因。明日はリカバリーを維持。",
        },
        {
          id: "adjust",
          tabLabel: "予定調整",
          prompt: "木曜のインターバルを1日後ろへずらしてプレビュー",
          modeLabel: "承認ゲート",
          requiresApproval: true,
          approvalLabel: "会話で確認が必要",
          approvalDetail: "apply_calendar_change · 木曜 → 金曜（確認待ち）",
          calls: [
            { tool: "read_calendar", summary: "木曜 6 × 3分インターバルを特定" },
            { tool: "preview_workouts", summary: "変更案と負荷推移をプレビュー" },
          ],
          result: "変更案を作成しました。承認するまでカレンダーは変更されません。",
        },
        {
          id: "trend",
          tabLabel: "フィットネス推移",
          prompt: "直近12週で有酸素効率は向上した？",
          modeLabel: "読み取り専用",
          calls: [
            { tool: "find_activities", summary: "12週間の有酸素ランを抽出" },
            { tool: "get_fitness_trends", summary: "実効 VO₂max 49.2 → 51.0" },
          ],
          result: "同一心拍帯ペースが 4:58/km → 4:46/km に改善しています。",
        },
      ],
    };
  }
  return {
    copyLabel: "Copy endpoint",
    copiedLabel: "Copied",
    clientsLabel: "Compatible MCP clients",
    stageCaptionTitle: "Live tool trace & approval gate",
    stageCaptionBody:
      "23 tools read-only by default; writes require chat confirmation.",
    scenarios: [
      {
        id: "fatigue",
        tabLabel: "Load review",
        prompt: "Why does this week feel harder than last week?",
        modeLabel: "Read-only",
        calls: [
          { tool: "review_training", summary: "7-day load 468 (+18%) · Form −9" },
          { tool: "get_training_day", summary: "Two hard sessions within 48 hours" },
        ],
        result:
          "Higher short-term load with compressed recovery. Keep tomorrow easy before reassessing.",
      },
      {
        id: "adjust",
        tabLabel: "Plan edit",
        prompt: "Move Thursday intervals to Friday and preview the load shift",
        modeLabel: "Approval gate",
        requiresApproval: true,
        approvalLabel: "Confirmation required",
        approvalDetail: "apply_calendar_change · Thu → Fri (pending)",
        calls: [
          { tool: "read_calendar", summary: "Located Thu 6 × 3 min intervals" },
          { tool: "preview_workouts", summary: "Computed shifted schedule & TSB" },
        ],
        result:
          "Draft change prepared. Your calendar stays untouched until you confirm.",
      },
      {
        id: "trend",
        tabLabel: "Fitness trend",
        prompt: "Has my aerobic running efficiency improved over 12 weeks?",
        modeLabel: "Read-only",
        calls: [
          { tool: "find_activities", summary: "Filtered 12-week aerobic runs" },
          { tool: "get_fitness_trends", summary: "Effective VO₂max 49.2 → 51.0" },
        ],
        result:
          "Pace at the same heart-rate band improved from 4:58/km to 4:46/km.",
      },
    ],
  };
}

export function HomeMcpStage({ lang }: { lang: string }) {
  const copy = getStageCopy(lang);
  const [activeId, setActiveId] = useState(copy.scenarios[0].id);
  const [copied, setCopied] = useState(false);

  const activeScenario =
    copy.scenarios.find((s) => s.id === activeId) ?? copy.scenarios[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(MCP_ENDPOINT);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      data-home-card="true"
      className="flex min-w-0 flex-col rounded-overlay border-0 bg-surface p-4 sm:p-6"
    >
      {/* 85% Miniature Interactive Agent Stage (affectUI style, always visible at opacity: 1) */}
      <div className="min-w-0 overflow-hidden rounded-card border-0 bg-[#111114] p-4 text-[#FAFAFA] sm:p-5">
        {/* Floating Agent Island Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-[#1A1A20] px-3 py-2">
          <div className="flex min-w-0 max-w-full flex-1 items-center gap-1.5 font-mono text-xs">
            <Terminal className="size-3.5 shrink-0 text-[#3AD98E]" aria-hidden="true" />
            <span className="shrink-0 font-semibold text-[#FAFAFA]">
              {MCP_SERVER_ID}
            </span>
            <span className="shrink-0 text-[#52525B]" aria-hidden="true">
              /
            </span>
            <code className="min-w-0 truncate text-[11px] text-[#A8A8B3]">
              {MCP_ENDPOINT}
            </code>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-compact bg-[#27272E] px-2.5 text-[11px] font-medium text-[#FAFAFA] transition-colors hover:bg-[#35353E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {copied ? (
              <Check className="size-3 text-[#3AD98E]" aria-hidden="true" />
            ) : (
              <Copy className="size-3 text-[#A8A8B3]" aria-hidden="true" />
            )}
            <span>{copied ? copy.copiedLabel : copy.copyLabel}</span>
          </button>
        </div>

        {/* Scenario Switcher Pills */}
        <div
          role="tablist"
          aria-label={copy.stageCaptionTitle}
          className="mt-4 flex flex-wrap gap-1.5"
        >
          {copy.scenarios.map((scenario) => {
            const isSelected = scenario.id === activeScenario.id;
            return (
              <button
                key={scenario.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveId(scenario.id)}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-badge border-0 px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  isSelected
                    ? "bg-[#FAFAFA] text-[#09090B]"
                    : "bg-[#1C1C22] text-[#A8A8B3] hover:text-[#FAFAFA]",
                )}
              >
                <span>{scenario.tabLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Active Prompt + Tool Calls + Human Approval Gate */}
        <div className="mt-4 space-y-3 font-mono">
          <div className="flex items-start justify-between gap-3">
            <p className="font-sans text-sm font-medium leading-6 text-[#FAFAFA]">
              “{activeScenario.prompt}”
            </p>
            <span className="shrink-0 rounded-badge bg-[#1E1E26] px-2.5 py-0.5 font-sans text-[11px] font-medium text-[#A8A8B3]">
              {activeScenario.modeLabel}
            </span>
          </div>

          <div className="space-y-1.5">
            {activeScenario.calls.map((call) => (
              <div
                key={call.tool}
                className="flex flex-col gap-0.5 rounded-control bg-[#18181E] px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
              >
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#3AD98E]">
                  <Check className="size-3.5 shrink-0" aria-hidden="true" />
                  {call.tool}
                </span>
                <span className="font-sans text-xs text-[#A8A8B3] tabular-nums">
                  {call.summary}
                </span>
              </div>
            ))}
          </div>

          {activeScenario.requiresApproval ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-[#13291E] px-3 py-2">
              <span className="inline-flex items-center gap-2 font-sans text-xs font-semibold text-[#3AD98E]">
                <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
                {activeScenario.approvalLabel}
              </span>
              <span className="text-[11px] text-[#D2F8E0]">
                {activeScenario.approvalDetail}
              </span>
            </div>
          ) : null}

          <p className="rounded-control bg-[#16161B] px-3.5 py-2.5 font-sans text-xs leading-6 text-[#E4E4E7]">
            {activeScenario.result}
          </p>
        </div>

        {/* Official AI Client Icon Dock */}
        <div className="mt-4 pt-3 border-t border-white/[0.08]">
          <p className="sr-only">{copy.clientsLabel}</p>
          <ul className="flex flex-wrap items-center gap-2">
            {HOME_MCP_CLIENTS.map((client) => (
              <li
                key={client.id}
                className="inline-flex items-center gap-1.5 rounded-badge bg-[#1A1A20] px-2.5 py-1 text-[11px] font-medium text-[#E4E4E7]"
              >
                <HomeMcpClientGlyph id={client.id} className="size-3.5" />
                <span>{client.label}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* 15% Minimal Caption (strictly 1 title + 1 single-line description) */}
      <div className="mt-4 px-1">
        <p className="text-sm font-semibold text-foreground">
          {copy.stageCaptionTitle}
        </p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
          {copy.stageCaptionBody}
        </p>
      </div>
    </div>
  );
}

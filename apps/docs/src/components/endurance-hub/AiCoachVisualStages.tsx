import { Check, RefreshCw, SlidersHorizontal } from "lucide-react";
import { CoachIcon } from "@/components/icons/client-icons";
import { EndurancePlatformBrandIcon } from "./EnduranceHubBrandIcons";
import styles from "./endurance-hub.module.css";
import { cn } from "@/lib/utils";

/** Compact single-layer visual graphic placed directly inside a flat step card (0 nested boxes). */
export function CoachingStepMicroStage({
  stepIndex,
  confirmLabel,
  discardLabel,
}: {
  stepIndex: number;
  confirmLabel: string;
  discardLabel: string;
}) {
  if (stepIndex === 0) {
    return (
      <div className="flex h-16 flex-col justify-between">
        <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <RefreshCw aria-hidden="true" className="size-3 text-brand-text" />
            <span translate="no">7d Auto-Push</span>
          </span>
          <span className="rounded-badge bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand-text">
            5 / 5
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <EndurancePlatformBrandIcon id="garmin" className="size-6" />
          <EndurancePlatformBrandIcon id="coros" className="size-6" />
          <EndurancePlatformBrandIcon id="wahoo" className="size-6" />
          <EndurancePlatformBrandIcon id="suunto" className="size-6" />
          <EndurancePlatformBrandIcon id="intervals" className="size-6" />
        </div>
      </div>
    );
  }

  if (stepIndex === 1) {
    return (
      <div className="flex h-16 flex-col justify-between">
        <div className="flex items-center justify-between text-[11px]">
          <span className={cn(styles.tabular, "font-semibold text-foreground")}>
            CTL 68
          </span>
          <span className={cn(styles.tabular, "text-muted-foreground")}>
            HRV 64ms · 7h 48m
          </span>
        </div>
        <svg viewBox="0 0 180 34" className="h-9 w-full" aria-hidden="true">
          <line
            x1="2"
            y1="17"
            x2="178"
            y2="17"
            stroke="var(--chart-grid)"
            strokeWidth="1"
          />
          <path
            d="M2 29 C 28 27, 48 22, 74 18 C 100 14, 128 10, 178 6"
            fill="none"
            stroke="var(--chart-fitness)"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M2 25 C 30 18, 54 9, 86 14 C 112 18, 136 23, 178 15"
            fill="none"
            stroke="var(--chart-fatigue)"
            strokeWidth="1.65"
            strokeDasharray="3 3"
            strokeLinecap="round"
          />
        </svg>
      </div>
    );
  }

  if (stepIndex === 2) {
    return (
      <div className="flex h-16 flex-col justify-between">
        <div className="inline-flex max-w-full items-center gap-1.5 self-start rounded-full bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground">
          <CoachIcon aria-hidden="true" className="size-3 shrink-0 text-brand" />
          <span className="truncate" translate="no">
            Tempo 14 km · +6 bpm
          </span>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-medium text-muted-foreground">
          <span translate="no">Pace</span>
          <span aria-hidden="true" className="opacity-40">
            /
          </span>
          <span translate="no">Power</span>
          <span aria-hidden="true" className="opacity-40">
            /
          </span>
          <span translate="no">RPE 7</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-16 flex-col justify-between">
      <div className="flex items-center justify-between text-[11px]">
        <span translate="no" className="font-medium text-muted-foreground">
          4×8m → 3×8m Z4
        </span>
        <span className="font-semibold text-brand-text">Draft</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="rounded-control bg-secondary px-2.5 py-1 text-[11px] font-medium text-secondary-foreground">
          {discardLabel}
        </span>
        <span className="inline-flex items-center gap-1 rounded-control bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground">
          <Check aria-hidden="true" className="size-3" />
          <span>{confirmLabel}</span>
        </span>
      </div>
    </div>
  );
}

/** Single-layer borderless apps/client settings list for AI long-term memory (p-5, 0 border, 0 nested boxes). */
export function AiMemoryControlStage({
  eyebrow,
  lang,
}: {
  eyebrow: string;
  lang: string;
}) {
  const isZh = lang === "zh";
  const isZhHant = lang === "zh-hant";
  const isJa = lang === "ja";

  const sampleRows = isZh
    ? [
        {
          tag: "目标",
          title: "秋季全马破 3:10",
          detail: "周日长距离 · 周四节奏跑",
          active: true,
        },
        {
          tag: "作息",
          title: "周二 / 周四上限 60 分钟",
          detail: "出差周优先低冲击有氧",
          active: true,
        },
        {
          tag: "伤病",
          title: "左小腿发紧 · 限制 Z4",
          detail: "恢复后可一键关闭该记忆",
          active: false,
        },
      ]
    : isZhHant
      ? [
          {
            tag: "目標",
            title: "秋季全馬破 3:10",
            detail: "週日長距離 · 週四節奏跑",
            active: true,
          },
          {
            tag: "作息",
            title: "週二 / 週四上限 60 分鐘",
            detail: "出差週優先低衝擊有氧",
            active: true,
          },
          {
            tag: "傷病",
            title: "左小腿緊繃 · 限制 Z4",
            detail: "恢復後可一鍵關閉此記憶",
            active: false,
          },
        ]
      : isJa
        ? [
            {
              tag: "目標",
              title: "秋のフルマラソン Sub-3:10",
              detail: "日曜ロング走 · 木曜テンポ走",
              active: true,
            },
            {
              tag: "予定",
              title: "火・木は最大 60 分まで",
              detail: "出張週は低衝撃の有酸素を優先",
              active: true,
            },
            {
              tag: "体調",
              title: "左ふくらはぎ張り · Z4 制限",
              detail: "回復後にワンクリックでオフ",
              active: false,
            },
          ]
        : [
            {
              tag: "Goal",
              title: "Sub-3:10 Autumn Marathon",
              detail: "Sun long run · Thu tempo build",
              active: true,
            },
            {
              tag: "Rule",
              title: "Tue / Thu cap at 60 min",
              detail: "Travel weeks default to Z2 aerobic",
              active: true,
            },
            {
              tag: "Note",
              title: "Left calf tightness · Z2 cap",
              detail: "Toggle off anytime once resolved",
              active: false,
            },
          ];

  return (
    <div
      data-hub-card="memory"
      className={cn(styles.flatCard, "min-w-0 overflow-hidden p-5")}
    >
      <div className="flex items-center justify-between pb-3.5">
        <span className="inline-flex min-w-0 items-center gap-2 text-xs font-semibold text-foreground">
          <SlidersHorizontal
            aria-hidden="true"
            className="size-3.5 shrink-0 text-brand-text"
          />
          <span className="truncate">{eyebrow}</span>
        </span>
        {/* Visual master toggle */}
        <span
          aria-hidden="true"
          className="inline-flex h-5 w-9 shrink-0 items-center justify-end rounded-badge bg-brand px-0.5"
        >
          <span className="size-4 rounded-full bg-white" />
        </span>
      </div>

      <ul className="divide-y divide-divider border-t border-divider">
        {sampleRows.map((row) => (
          <li
            key={row.title}
            className="flex items-center justify-between gap-3 py-3 last:pb-0"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="shrink-0 text-[11px] font-semibold text-muted-foreground">
                  {row.tag}
                </span>
                <span className="truncate text-xs font-semibold text-foreground">
                  {row.title}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {row.detail}
              </p>
            </div>
            <span
              aria-hidden="true"
              className={cn(
                "inline-flex h-4.5 w-8 shrink-0 items-center rounded-badge px-0.5",
                row.active
                  ? "justify-end bg-brand"
                  : "justify-start bg-track",
              )}
            >
              <span className="size-3.5 rounded-full bg-white" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

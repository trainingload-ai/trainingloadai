import { Check, RefreshCw, SlidersHorizontal, Sparkles } from "lucide-react";
import { EndurancePlatformBrandIcon } from "./EnduranceHubBrandIcons";
import styles from "./endurance-hub.module.css";
import { cn } from "@/lib/utils";

/** affectUI-inspired 85% pure micro-UI visual preview for each step of the 4-step coaching loop. */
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
      <div className={cn(styles.visualCanvas, "flex h-32 flex-col justify-between p-4")}>
        <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <RefreshCw aria-hidden="true" className="size-3 text-brand-text" />
            <span translate="no">7d Auto-Push</span>
          </span>
          <span className="rounded-badge bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand-text">
            2-Way
          </span>
        </div>
        <div className={cn(styles.microCard, "flex items-center justify-between px-3 py-2.5")}>
          <div className="flex items-center -space-x-1.5">
            <EndurancePlatformBrandIcon id="garmin" className="size-6" />
            <EndurancePlatformBrandIcon id="coros" className="size-6" />
            <EndurancePlatformBrandIcon id="wahoo" className="size-6" />
            <EndurancePlatformBrandIcon id="suunto" className="size-6" />
          </div>
          <span className={cn(styles.tabular, "text-[11px] font-semibold text-foreground")}>
            5 / 5
          </span>
        </div>
      </div>
    );
  }

  if (stepIndex === 1) {
    return (
      <div className={cn(styles.visualCanvas, "flex h-32 flex-col justify-between p-4")}>
        <div className="flex items-center justify-between text-[11px]">
          <span className={cn(styles.tabular, "font-semibold text-foreground")}>
            CTL 68
          </span>
          <span className={cn(styles.tabular, "font-medium text-muted-foreground")}>
            HRV 64ms · 7h 48m
          </span>
        </div>
        <div className={cn(styles.microCard, "px-3 py-2")}>
          <svg
            viewBox="0 0 180 42"
            className="h-10 w-full"
            aria-hidden="true"
          >
            <path
              d="M4 34 C 28 32, 46 27, 72 23 C 96 19, 122 15, 148 12 L 176 9"
              fill="none"
              stroke="var(--chart-fitness)"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path
              d="M4 30 C 30 22, 54 12, 84 16 C 110 20, 134 26, 176 18"
              fill="none"
              stroke="var(--chart-fatigue)"
              strokeWidth="1.75"
              strokeDasharray="3 3"
              strokeLinecap="round"
            />
          </svg>
        </div>
      </div>
    );
  }

  if (stepIndex === 2) {
    return (
      <div className={cn(styles.visualCanvas, "flex h-32 flex-col justify-center gap-2.5 p-4")}>
        {/* affectUI Agent Island floating status pill */}
        <div className="mx-auto inline-flex max-w-full items-center gap-2 rounded-full bg-primary px-3 py-1.5 text-[11px] font-medium text-primary-foreground shadow-sm">
          <Sparkles aria-hidden="true" className="size-3 shrink-0 text-brand" />
          <span className="truncate" translate="no">
            Tempo 14 km · +6 bpm drift
          </span>
        </div>
        <div className="flex items-center justify-center gap-2 text-[10px] font-medium text-muted-foreground">
          <span className="rounded-badge bg-card px-2 py-0.5 text-foreground shadow-xs">
            Pace
          </span>
          <span className="rounded-badge bg-card px-2 py-0.5 text-foreground shadow-xs">
            Power
          </span>
          <span className="rounded-badge bg-card px-2 py-0.5 text-foreground shadow-xs">
            RPE 7
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className={cn(styles.visualCanvas, "flex h-32 flex-col justify-between p-4")}>
      <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
        <span translate="no">4×8m → 3×8m Z4</span>
        <span className="text-[10px] font-semibold text-brand-text">Draft</span>
      </div>
      <div className={cn(styles.microCard, "flex items-center justify-between gap-2 px-2.5 py-2")}>
        <span className="rounded-control bg-secondary px-2 py-1 text-[10px] font-medium text-secondary-foreground">
          {discardLabel}
        </span>
        <span className="inline-flex items-center gap-1 rounded-control bg-primary px-2.5 py-1 text-[10px] font-medium text-primary-foreground">
          <Check aria-hidden="true" className="size-3" />
          <span>{confirmLabel}</span>
        </span>
      </div>
    </div>
  );
}

/** affectUI-inspired transparent AI memory switch preview card with concrete athlete rules. */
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
        { tag: "目标", title: "秋季全马破 3:10", detail: "周日长距离 · 周四节奏跑", active: true },
        { tag: "作息", title: "周二 / 周四上限 60 分钟", detail: "出差周优先低冲击有氧", active: true },
        { tag: "伤病", title: "左小腿发紧 · 限制 Z4", detail: "恢复后可一键关闭该记忆", active: false },
      ]
    : isZhHant
      ? [
          { tag: "目標", title: "秋季全馬破 3:10", detail: "週日長距離 · 週四節奏跑", active: true },
          { tag: "作息", title: "週二 / 週四上限 60 分鐘", detail: "出差週優先低衝擊有氧", active: true },
          { tag: "傷病", title: "左小腿緊繃 · 限制 Z4", detail: "恢復後可一鍵關閉此記憶", active: false },
        ]
      : isJa
        ? [
            { tag: "目標", title: "秋のフルマラソン Sub-3:10", detail: "日曜ロング走 · 木曜テンポ走", active: true },
            { tag: "予定", title: "火・木は最大 60 分まで", detail: "出張週は低衝撃の有酸素を優先", active: true },
            { tag: "体調", title: "左ふくらはぎ張り · Z4 制限", detail: "回復後にワンクリックでオフ", active: false },
          ]
        : [
            { tag: "Goal", title: "Sub-3:10 Autumn Marathon", detail: "Sun long run · Thu tempo build", active: true },
            { tag: "Rule", title: "Tue / Thu cap at 60 min", detail: "Travel weeks default to Z2 aerobic", active: true },
            { tag: "Note", title: "Left calf tightness · Z2 cap", detail: "Toggle off anytime once resolved", active: false },
          ];

  return (
    <div className={cn(styles.visualCanvas, "min-w-0 p-4 sm:p-5")}>
      <div className={cn(styles.microCard, "min-w-0 overflow-hidden")}>
        <div className="flex items-center justify-between border-b border-divider px-4 py-3">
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
            <span className="size-4 rounded-full bg-white shadow-xs" />
          </span>
        </div>

        <ul className="divide-y divide-divider">
          {sampleRows.map((row) => (
            <li
              key={row.title}
              className="flex items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="shrink-0 rounded-xs bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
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
                <span className="size-3.5 rounded-full bg-white shadow-xs" />
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

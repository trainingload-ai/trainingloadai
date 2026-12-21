import { Check, Watch } from "lucide-react";
import { CoachIcon, PlanIcon } from "@/components/icons/client-icons";
import styles from "./plan-landing.module.css";

type StageLocaleCopy = {
  step1Label: string;
  step1Badge: string;
  step1Sessions: Array<{
    day: string;
    title: string;
    meta: string;
    intensity: "easy" | "quality" | "long";
  }>;
  step2Label: string;
  step2Meta: string;
  step3Label: string;
  step3Trigger: string;
  step3Before: string;
  step3After: string;
  step3Confirm: string;
  step3Dismiss: string;
};

const STAGE_COPY: Record<string, StageLocaleCopy> = {
  zh: {
    step1Label: "免费官方课表入历",
    step1Badge: "免费",
    step1Sessions: [
      { day: "周二", title: "轻松有氧跑", meta: "45 分钟 · RPE 3–4", intensity: "easy" },
      { day: "周四", title: "受控节奏跑", meta: "50 分钟 · RPE 7", intensity: "quality" },
      { day: "周日", title: "耐力长距离", meta: "85 分钟 · RPE 4", intensity: "long" },
    ],
    step2Label: "5 平台手表自动推表",
    step2Meta: "结构化分段同步",
    step3Label: "状态波动 · 可确认微调草案",
    step3Trigger: "昨日漏训且疲劳偏高",
    step3Before: "周四 节奏跑 50 分钟",
    step3After: "改为 轻松恢复跑 35 分钟",
    step3Confirm: "确认应用",
    step3Dismiss: "保持原计划",
  },
  "zh-hant": {
    step1Label: "免費官方課表加入日曆",
    step1Badge: "免費",
    step1Sessions: [
      { day: "週二", title: "輕鬆有氧跑", meta: "45 分鐘 · RPE 3–4", intensity: "easy" },
      { day: "週四", title: "受控節奏跑", meta: "50 分鐘 · RPE 7", intensity: "quality" },
      { day: "週日", title: "耐力長距離", meta: "85 分鐘 · RPE 4", intensity: "long" },
    ],
    step2Label: "5 平台手錶自動推表",
    step2Meta: "結構化課表同步",
    step3Label: "狀態波動 · 可確認微調草案",
    step3Trigger: "昨日漏訓且疲勞偏高",
    step3Before: "週四 節奏跑 50 分鐘",
    step3After: "改為 輕鬆恢復跑 35 分鐘",
    step3Confirm: "確認套用",
    step3Dismiss: "維持原計畫",
  },
  en: {
    step1Label: "Official schedule on calendar",
    step1Badge: "Free",
    step1Sessions: [
      { day: "Tue", title: "Easy aerobic run", meta: "45 min · RPE 3–4", intensity: "easy" },
      { day: "Thu", title: "Controlled tempo", meta: "50 min · RPE 7", intensity: "quality" },
      { day: "Sun", title: "Endurance long run", meta: "85 min · RPE 4", intensity: "long" },
    ],
    step2Label: "Auto-push to 5 watch platforms",
    step2Meta: "Structured steps synced",
    step3Label: "AI coach confirmable draft",
    step3Trigger: "Missed session + elevated fatigue",
    step3Before: "Thu Tempo · 50 min",
    step3After: "Swap to Easy Run · 35 min",
    step3Confirm: "Confirm change",
    step3Dismiss: "Keep plan",
  },
  ja: {
    step1Label: "公式メニューをカレンダーに追加",
    step1Badge: "無料",
    step1Sessions: [
      { day: "火", title: "イージー有酸素ラン", meta: "45分 · RPE 3–4", intensity: "easy" },
      { day: "木", title: "コントロールテンポ走", meta: "50分 · RPE 7", intensity: "quality" },
      { day: "日", title: "ロング走", meta: "85分 · RPE 4", intensity: "long" },
    ],
    step2Label: "5プラットフォームへ自動送信",
    step2Meta: "構造化ワークアウト同期",
    step3Label: "AIコーチの確認付き調整案",
    step3Trigger: "前日スキップ＋疲労上昇",
    step3Before: "木 テンポ走 50分",
    step3After: "変更案 リカバリー走 35分",
    step3Confirm: "変更を適用",
    step3Dismiss: "元の予定を維持",
  },
  ko: {
    step1Label: "공식 플랜 캘린더에 추가",
    step1Badge: "무료",
    step1Sessions: [
      { day: "화", title: "이지 유산소 러닝", meta: "45분 · RPE 3–4", intensity: "easy" },
      { day: "목", title: "템포 런", meta: "50분 · RPE 7", intensity: "quality" },
      { day: "일", title: "장거리 지구력 러닝", meta: "85분 · RPE 4", intensity: "long" },
    ],
    step2Label: "5개 워치 플랫폼 자동 전송",
    step2Meta: "구조화 워크아웃 동기화",
    step3Label: "AI 코치 확인형 조정 초안",
    step3Trigger: "훈련 누락 + 피로도 상승",
    step3Before: "목 템포 런 50분",
    step3After: "변경안 회복 러닝 35분",
    step3Confirm: "변경 적용",
    step3Dismiss: "유지",
  },
  de: {
    step1Label: "Offiziellen Plan im Kalender führen",
    step1Badge: "Kostenlos",
    step1Sessions: [
      { day: "Di", title: "Lockerer Dauerlauf", meta: "45 Min · RPE 3–4", intensity: "easy" },
      { day: "Do", title: "Kontrollierter Tempolauf", meta: "50 Min · RPE 7", intensity: "quality" },
      { day: "So", title: "Langer Lauf", meta: "85 Min · RPE 4", intensity: "long" },
    ],
    step2Label: "Auto-Push an 5 Uhr-Plattformen",
    step2Meta: "Strukturierte Einheiten",
    step3Label: "Bestätigbarer AI-Coach-Entwurf",
    step3Trigger: "Ausfall + erhöhte Ermüdung",
    step3Before: "Do Tempolauf · 50 Min",
    step3After: "Vorschlag: Lockerer Lauf · 35 Min",
    step3Confirm: "Übernehmen",
    step3Dismiss: "Beibehalten",
  },
  fr: {
    step1Label: "Plan officiel dans le calendrier",
    step1Badge: "Gratuit",
    step1Sessions: [
      { day: "Mar", title: "Footing aérobie facile", meta: "45 min · RPE 3–4", intensity: "easy" },
      { day: "Jeu", title: "Allure tempo contrôlée", meta: "50 min · RPE 7", intensity: "quality" },
      { day: "Dim", title: "Sortie longue", meta: "85 min · RPE 4", intensity: "long" },
    ],
    step2Label: "Envoi auto vers 5 plateformes montre",
    step2Meta: "Séances structurées",
    step3Label: "Proposition AI Coach à confirmer",
    step3Trigger: "Séance manquée + fatigue élevée",
    step3Before: "Jeu Tempo · 50 min",
    step3After: "Proposé : Footing facile · 35 min",
    step3Confirm: "Confirmer",
    step3Dismiss: "Conserver",
  },
  es: {
    step1Label: "Plan oficial en tu calendario",
    step1Badge: "Gratis",
    step1Sessions: [
      { day: "Mar", title: "Rodaje aeróbico suave", meta: "45 min · RPE 3–4", intensity: "easy" },
      { day: "Jue", title: "Tempo controlado", meta: "50 min · RPE 7", intensity: "quality" },
      { day: "Dom", title: "Tirada larga", meta: "85 min · RPE 4", intensity: "long" },
    ],
    step2Label: "Envío automático a 5 plataformas",
    step2Meta: "Sesiones estructuradas",
    step3Label: "Borrador confirmable de AI Coach",
    step3Trigger: "Sesión omitida + fatiga alta",
    step3Before: "Jue Tempo · 50 min",
    step3After: "Propuesta: Rodaje suave · 35 min",
    step3Confirm: "Confirmar",
    step3Dismiss: "Mantener",
  },
  it: {
    step1Label: "Piano ufficiale in calendario",
    step1Badge: "Gratis",
    step1Sessions: [
      { day: "Mar", title: "Corsa aerobica facile", meta: "45 min · RPE 3–4", intensity: "easy" },
      { day: "Gio", title: "Tempo controllato", meta: "50 min · RPE 7", intensity: "quality" },
      { day: "Dom", title: "Lungo aerobico", meta: "85 min · RPE 4", intensity: "long" },
    ],
    step2Label: "Invio auto a 5 piattaforme orologio",
    step2Meta: "Allenamenti strutturati",
    step3Label: "Bozza AI Coach da confermare",
    step3Trigger: "Uscita saltata + fatica elevata",
    step3Before: "Gio Tempo · 50 min",
    step3After: "Proposta: Corsa facile · 35 min",
    step3Confirm: "Conferma",
    step3Dismiss: "Mantieni",
  },
  "pt-BR": {
    step1Label: "Plano oficial no calendário",
    step1Badge: "Grátis",
    step1Sessions: [
      { day: "Ter", title: "Corrida aeróbica leve", meta: "45 min · RPE 3–4", intensity: "easy" },
      { day: "Qui", title: "Ritmo controlado", meta: "50 min · RPE 7", intensity: "quality" },
      { day: "Dom", title: "Longão de resistência", meta: "85 min · RPE 4", intensity: "long" },
    ],
    step2Label: "Envio automático para 5 plataformas",
    step2Meta: "Treinos estruturados",
    step3Label: "Ajuste do AI Coach para confirmar",
    step3Trigger: "Treino perdido + fadiga elevada",
    step3Before: "Qui Ritmo · 50 min",
    step3After: "Sugestão: Corrida leve · 35 min",
    step3Confirm: "Confirmar",
    step3Dismiss: "Manter",
  },
};

function resolveStageCopy(lang: string): StageLocaleCopy {
  const normalized = lang.toLowerCase();
  if (normalized in STAGE_COPY) return STAGE_COPY[normalized];
  if (normalized.startsWith("zh-hant")) return STAGE_COPY["zh-hant"];
  if (normalized.startsWith("zh")) return STAGE_COPY.zh;
  if (normalized.startsWith("pt")) return STAGE_COPY["pt-BR"];
  const base = normalized.split("-")[0];
  return STAGE_COPY[base] ?? STAGE_COPY.en;
}

type WatchPlatformId = "garmin" | "coros" | "wahoo" | "suunto" | "intervals";

const WATCH_PLATFORMS: ReadonlyArray<{ id: WatchPlatformId; name: string }> = [
  { id: "garmin", name: "Garmin" },
  { id: "coros", name: "COROS" },
  { id: "wahoo", name: "Wahoo" },
  { id: "suunto", name: "Suunto" },
  { id: "intervals", name: "Intervals.icu" },
];

function WatchPlatformIcon({ id }: { id: WatchPlatformId }) {
  const base =
    "inline-flex size-5 shrink-0 items-center justify-center rounded-full";
  switch (id) {
    case "garmin":
      return (
        <span className={`${base} bg-white dark:bg-white/95`}>
          <svg viewBox="0 0 24 24" className="size-3" aria-hidden="true">
            <path
              d="M19.86 19.65H4.14c-.57 0-1.08-.28-1.36-.78s-.28-1.06 0-1.56L10.64 3.7c.28-.5.79-.78 1.36-.78s1.08.28 1.36.78l7.86 13.61c.28.5.28 1.06 0 1.56s-.79.78-1.36.78Z"
              fill="#007CC3"
            />
          </svg>
        </span>
      );
    case "coros":
      return (
        <span className={`${base} bg-white dark:bg-white/95`}>
          <svg viewBox="0 0 24 24" className="size-3.5" aria-hidden="true">
            <path
              d="M12.80 2.13L5.87 6.13L5.87 14.00L6.80 14.40L7.47 9.07L7.87 7.87L13.60 4.53L19.73 7.07L19.60 5.87Z"
              fill="#EA2638"
            />
            <path
              d="M13.87 5.73L13.07 6.40L18.13 10.27L18.13 17.33L12.93 21.20L14.00 21.73L15.07 21.07L20.67 17.87L20.67 9.73Z"
              fill="#EA2638"
            />
            <path
              d="M4.13 8.13L4.80 14.53L5.33 15.07L10.93 18.27L16.93 15.73L17.07 16.80L15.60 17.60L10.13 20.67L3.33 16.80L3.20 8.80Z"
              fill="#EA2638"
            />
          </svg>
        </span>
      );
    case "wahoo":
      return (
        <span className={`${base} bg-[#18181B] dark:bg-[#2E2E36]`}>
          <svg viewBox="0 22 82 46" className="size-3.5" aria-hidden="true">
            <path
              d="M26.3106 46.6057L36.5976 24.8261H45.2064L55.4935 46.6057L65.7805 24.8261H81.804L60.4393 65.0099H51.0317L40.9061 43.0032L30.7804 65.0099H21.3728L0 24.8261H16.1042L26.3106 46.6057Z"
              fill="#FFFFFF"
            />
          </svg>
        </span>
      );
    case "suunto":
      return (
        <span className={`${base} bg-white dark:bg-white/95`}>
          <svg viewBox="62 -3 25 20" className="size-3" aria-hidden="true">
            <path
              fill="#F03241"
              d="m74.46.115-9.51 13.58a.27.27 0 0 0 .222.425H84.19a.27.27 0 0 0 .222-.425L74.9.115a.27.27 0 0 0-.442 0"
            />
          </svg>
        </span>
      );
    case "intervals":
      return (
        <span className={base}>
          <svg
            viewBox="0 0 163.28571 163.28572"
            className="size-4"
            aria-hidden="true"
          >
            <circle cx="81.642855" cy="81.64286" r="81.64" fill="#dd0447" />
            <g
              transform="matrix(1.504571,0,0,1.504571,6.462733,5.414828)"
              fill="#ffffff"
            >
              <path d="M 98.569,57.02 77.278,54.093 69.022,17.449 69.01,17.389 C 68.621,15.678 67.296,14.25 65.473,13.817 62.921,13.212 60.361,14.79 59.756,17.342 L 48.048,66.696 37.007,32.288 36.992,32.24 c -0.437,-1.327 -1.514,-2.415 -2.965,-2.803 -2.286,-0.612 -4.636,0.746 -5.247,3.032 L 22.842,54.662 1.464,57.02 c -0.633,0.07 -1.156,0.57 -1.229,1.229 -0.084,0.763 0.466,1.449 1.229,1.534 l 24.618,2.715 c 1.702,0.189 3.342,-0.871 3.825,-2.573 l 0.123,-0.434 3.177,-11.179 11.488,35.134 c 0.433,1.292 1.5,2.371 2.918,2.735 2.224,0.571 4.491,-0.769 5.062,-2.993 l 0.007,-0.026 11.338,-44.156 4.502,20.453 0.132,0.603 c 0.465,2.084 2.459,3.497 4.611,3.201 l 25.302,-3.479 c 0.604,-0.083 1.104,-0.558 1.191,-1.191 0.108,-0.765 -0.426,-1.468 -1.189,-1.573 z" />
            </g>
          </svg>
        </span>
      );
  }
}

export function PlanWorkflowStage({ lang }: { lang: string }) {
  const stage = resolveStageCopy(lang);

  return (
    <div
      aria-hidden="true"
      data-plan-card="workflow-stage"
      className={styles.workflowStage}
    >
      <div className="divide-y divide-divider">
        {/* Row 1: Official schedule added free to calendar */}
        <div className="pb-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <PlanIcon className="size-3.5 text-muted-foreground" />
              <span>{stage.step1Label}</span>
            </div>
            <span className="text-[11px] font-semibold text-brand-text">
              {stage.step1Badge}
            </span>
          </div>
          <ul className="mt-3.5 space-y-2.5">
            {stage.step1Sessions.map((session) => (
              <li
                key={`${session.day}-${session.title}`}
                className="flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="w-8 shrink-0 font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                    {session.day}
                  </span>
                  <span
                    className={`h-3 w-1 shrink-0 rounded-full ${
                      session.intensity === "quality"
                        ? "bg-load"
                        : session.intensity === "long"
                          ? "bg-brand"
                          : "bg-muted-foreground/45"
                    }`}
                  />
                  <span className="truncate font-medium text-foreground">
                    {session.title}
                  </span>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                  {session.meta}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Row 2: 5-platform automatic watch push */}
        <div className="py-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <Watch className="size-3.5 text-muted-foreground" />
              <span>{stage.step2Label}</span>
            </div>
            <span className="text-[11px] font-medium text-muted-foreground">
              {stage.step2Meta}
            </span>
          </div>
          <ul className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-2.5">
            {WATCH_PLATFORMS.map((platform) => (
              <li
                key={platform.id}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground"
              >
                <WatchPlatformIcon id={platform.id} />
                <span translate="no">{platform.name}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Row 3: Confirmable AI Coach adjustment draft */}
        <div className="pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <CoachIcon className="size-3.5 text-brand-text" />
              <span>{stage.step3Label}</span>
            </div>
            <span className="text-[11px] font-medium text-muted-foreground">
              {stage.step3Trigger}
            </span>
          </div>
          <div className="mt-3.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs text-muted-foreground line-through decoration-muted-foreground/50">
                {stage.step3Before}
              </div>
              <div className="text-sm font-semibold text-foreground">
                {stage.step3After}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="inline-flex h-8 items-center gap-1.5 rounded-control bg-primary px-3 text-xs font-semibold text-primary-foreground">
                <Check className="size-3.5" />
                {stage.step3Confirm}
              </span>
              <span className="inline-flex h-8 items-center rounded-control px-2.5 text-xs font-medium text-muted-foreground">
                {stage.step3Dismiss}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

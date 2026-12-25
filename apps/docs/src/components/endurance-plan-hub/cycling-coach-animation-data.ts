export type CalendarDaySlot = {
  id: string;
  dayShort: string;
  /** Shown in focused mobile 3-day strip so mobile sees the exact action without horizontal scroll */
  mobileFocus?: boolean;
  /** Original planned workout (undefined = planned rest day) */
  planned?: {
    title: string;
    tag: string;
    intensityBars: readonly number[];
    zoneTone: "aerobic" | "threshold" | "tempo" | "recovery";
  };
  /** Real-life event lighting up this day at Stage 1+ */
  actualEvent?: {
    badge: string;
    title: string;
    detail: string;
    intensityBars?: readonly number[];
  };
  /** Coach draft replacement shown dashed at Stage 2-3 and confirmed solid at Stage 4 */
  proposed?: {
    title: string;
    tag: string;
    /** True when the coach proposes shifting a ride to a rest day (renders RestIcon + zero intensity bars) */
    isRest?: boolean;
    intensityBars?: readonly number[];
    zoneTone: "aerobic" | "threshold" | "tempo" | "recovery";
  };
  /** Protected anchor session highlighted at Stage 2+ */
  protectedBadge?: string;
};

export type CyclingAnimationScenario = {
  id: "extra-ride" | "busy-week";
  tabLabel: string;
  /** Concise single-line label for narrow mobile tabs (< 480px) */
  tabLabelShort?: string;
  goalPill: string;
  availabilityPill: string;
  scheduleCaption: string;
  /** Shown once Stage 4 confirms when ride count changes (e.g. 3 rides -> 2 rides + Thu rest) */
  adjustedScheduleCaption?: string;
  mobileCaption: string;
  days: readonly CalendarDaySlot[];
  /** Exactly one concise, non-repeating coach explanation per stage (0..4) */
  stageMessage: readonly [string, string, string, string, string];
  pendingCountLabel: string;
  confirmedToast: string;
};

export type CyclingAnimationCopy = {
  demoBadge: string;
  demoDisclaimer: string;
  demoPreviewTag: string;
  playLabel: string;
  pauseLabel: string;
  replayLabel: string;
  stageLabels: readonly [string, string, string, string, string];
  coachName: string;
  discardLabel: string;
  confirmLabel: string;
  confirmedLabel: string;
  waitingLabel: string;
  restLabel: string;
  noLoadLabel: string;
  draftBadge: string;
  updatedBadge: string;
  confirmBoundaryNote: string;
  ctaLabel: string;
  viewPhasesLabel: string;
  scenarios: readonly [CyclingAnimationScenario, CyclingAnimationScenario];
};

type AnimationChrome = Omit<CyclingAnimationCopy, "scenarios">;

const CHROME_BY_LOCALE: Record<string, AnimationChrome> = {
  zh: {
    demoBadge: "动态周历演示",
    demoDisclaimer: "演示样例 · 不读取访客数据，不写入真实日历",
    demoPreviewTag: "演示交互",
    playLabel: "播放",
    pauseLabel: "暂停",
    replayLabel: "重播",
    stageLabels: ["1. 排课", "2. 变化", "3. 建议", "4. 确认", "5. 更新"],
    coachName: "AI 骑行教练",
    discardLabel: "保持原课",
    confirmLabel: "确认更新",
    confirmedLabel: "示例已确认",
    waitingLabel: "待触发调课建议",
    restLabel: "休息日",
    noLoadLabel: "无训练负荷",
    draftBadge: "待确认",
    updatedBadge: "已更新",
    confirmBoundaryNote: "演示流程：在应用中，所有调课均需你本人确认后才会写入日历。",
    ctaLabel: "去应用中生成我的计划",
    viewPhasesLabel: "查看阶段参考",
  },
  "zh-hant": {
    demoBadge: "動態週曆示範",
    demoDisclaimer: "示範樣例 · 不讀取訪客資料，不寫入真實日曆",
    demoPreviewTag: "示範互動",
    playLabel: "播放",
    pauseLabel: "暫停",
    replayLabel: "重播",
    stageLabels: ["1. 排課", "2. 變化", "3. 建議", "4. 確認", "5. 更新"],
    coachName: "AI 騎行教練",
    discardLabel: "保留原課",
    confirmLabel: "確認更新",
    confirmedLabel: "範例已確認",
    waitingLabel: "待觸發調課建議",
    restLabel: "休息日",
    noLoadLabel: "無訓練負荷",
    draftBadge: "待確認",
    updatedBadge: "已更新",
    confirmBoundaryNote: "示範流程：在應用程式中，所有調課皆須你確認後才會寫入日曆。",
    ctaLabel: "前往應用程式產生我的計畫",
    viewPhasesLabel: "檢視階段參考",
  },
  en: {
    demoBadge: "Live calendar demo",
    demoDisclaimer: "Illustrative demo · No visitor data read, no live writes",
    demoPreviewTag: "Demo preview",
    playLabel: "Play",
    pauseLabel: "Pause",
    replayLabel: "Replay",
    stageLabels: ["1. Plan", "2. Shift", "3. Draft", "4. Confirm", "5. Done"],
    coachName: "AI Cycling Coach",
    discardLabel: "Keep original",
    confirmLabel: "Confirm update",
    confirmedLabel: "Confirmed (demo)",
    waitingLabel: "Awaiting adjustment",
    restLabel: "Rest",
    noLoadLabel: "No ride load",
    draftBadge: "Draft",
    updatedBadge: "Updated",
    confirmBoundaryNote: "Demo walkthrough: in the app, your live calendar only changes after you confirm.",
    ctaLabel: "Build my real plan in app",
    viewPhasesLabel: "View phase reference",
  },
  ja: {
    demoBadge: "週間カレンダーデモ",
    demoDisclaimer: "デモ表示 · 訪問者データは読み取りません",
    demoPreviewTag: "デモ操作",
    playLabel: "再生",
    pauseLabel: "一時停止",
    replayLabel: "もう一度",
    stageLabels: ["1. 計画", "2. 変化", "3. 提案", "4. 確認", "5. 反映"],
    coachName: "AI サイクリングコーチ",
    discardLabel: "元に戻す",
    confirmLabel: "変更を確定",
    confirmedLabel: "確認済み（デモ）",
    waitingLabel: "提案待ち",
    restLabel: "休養日",
    noLoadLabel: "負荷なし",
    draftBadge: "確認待ち",
    updatedBadge: "反映済み",
    confirmBoundaryNote: "デモ表示：アプリではあなたが確定した後にのみカレンダーへ反映されます。",
    ctaLabel: "アプリで自分の計画を作る",
    viewPhasesLabel: "期分け参考を見る",
  },
  ko: {
    demoBadge: "주간 캘린더 데모",
    demoDisclaimer: "시연 예시 · 방문자 데이터를 읽지 않습니다",
    demoPreviewTag: "시연 조작",
    playLabel: "재생",
    pauseLabel: "일시정지",
    replayLabel: "다시 보기",
    stageLabels: ["1. 배정", "2. 변화", "3. 제안", "4. 확인", "5. 반영"],
    coachName: "AI 사이클링 코치",
    discardLabel: "유지",
    confirmLabel: "변경 확인",
    confirmedLabel: "확인됨(예시)",
    waitingLabel: "조정 대기",
    restLabel: "휴식일",
    noLoadLabel: "부하 없음",
    draftBadge: "대기",
    updatedBadge: "반영됨",
    confirmBoundaryNote: "시연 흐름: 앱에서는 사용자가 직접 확인한 뒤에만 캘린더가 바뀝니다.",
    ctaLabel: "앱에서 내 플랜 만들기",
    viewPhasesLabel: "단계 참고 보기",
  },
  de: {
    demoBadge: "Live-Kalender-Demo",
    demoDisclaimer: "Demo · Keine Besucherdaten gelesen",
    demoPreviewTag: "Demo-Aktion",
    playLabel: "Abspielen",
    pauseLabel: "Pause",
    replayLabel: "Neu starten",
    stageLabels: ["1. Plan", "2. Lage", "3. Entwurf", "4. OK", "5. Fertig"],
    coachName: "KI-Radcoach",
    discardLabel: "Behalten",
    confirmLabel: "Bestätigen",
    confirmedLabel: "Bestätigt (Demo)",
    waitingLabel: "Wartet auf Vorschlag",
    restLabel: "Ruhetag",
    noLoadLabel: "Keine Last",
    draftBadge: "Entwurf",
    updatedBadge: "Aktualisiert",
    confirmBoundaryNote: "Demo: In der App ändert sich dein Kalender erst nach deiner Bestätigung.",
    ctaLabel: "Meinen echten Plan erstellen",
    viewPhasesLabel: "Phasenreferenz ansehen",
  },
  fr: {
    demoBadge: "Démo calendrier",
    demoDisclaimer: "Exemple animé · Aucune donnée lue",
    demoPreviewTag: "Action démo",
    playLabel: "Lire",
    pauseLabel: "Pause",
    replayLabel: "Revoir",
    stageLabels: ["1. Plan", "2. Écart", "3. Avis", "4. Valider", "5. À jour"],
    coachName: "Coach IA Cyclisme",
    discardLabel: "Garder",
    confirmLabel: "Confirmer",
    confirmedLabel: "Confirmé (démo)",
    waitingLabel: "En attente",
    restLabel: "Repos",
    noLoadLabel: "Sans charge",
    draftBadge: "Brouillon",
    updatedBadge: "Mis à jour",
    confirmBoundaryNote: "Démo : dans l’app, votre calendrier ne change qu’après votre confirmation.",
    ctaLabel: "Créer mon vrai plan",
    viewPhasesLabel: "Voir les phases",
  },
  es: {
    demoBadge: "Demo de calendario",
    demoDisclaimer: "Demo ilustrativa · Sin datos del visitante",
    demoPreviewTag: "Acción demo",
    playLabel: "Reproducir",
    pauseLabel: "Pausar",
    replayLabel: "Repetir",
    stageLabels: ["1. Plan", "2. Cambio", "3. Ajuste", "4. OK", "5. Listo"],
    coachName: "Entrenador IA Ciclismo",
    discardLabel: "Mantener",
    confirmLabel: "Confirmar",
    confirmedLabel: "Confirmado (demo)",
    waitingLabel: "En espera",
    restLabel: "Descanso",
    noLoadLabel: "Sin carga",
    draftBadge: "Borrador",
    updatedBadge: "Actualizado",
    confirmBoundaryNote: "Demo: en la app, tu calendario solo cambia cuando tú confirmas.",
    ctaLabel: "Crear mi plan real en la app",
    viewPhasesLabel: "Ver referencia de fases",
  },
  "pt-BR": {
    demoBadge: "Demo do calendário",
    demoDisclaimer: "Demo ilustrativa · Sem leitura de dados",
    demoPreviewTag: "Ação demo",
    playLabel: "Reproduzir",
    pauseLabel: "Pausar",
    replayLabel: "Repetir",
    stageLabels: ["1. Plano", "2. Ajuste", "3. Proposta", "4. OK", "5. Pronto"],
    coachName: "Treinador IA Ciclismo",
    discardLabel: "Manter",
    confirmLabel: "Confirmar",
    confirmedLabel: "Confirmado (demo)",
    waitingLabel: "Aguardando",
    restLabel: "Descanso",
    noLoadLabel: "Sem carga",
    draftBadge: "Rascunho",
    updatedBadge: "Atualizado",
    confirmBoundaryNote: "Demo: no app, seu calendário só muda depois da sua confirmação.",
    ctaLabel: "Criar meu plano real no app",
    viewPhasesLabel: "Ver referência de fases",
  },
  it: {
    demoBadge: "Demo calendario",
    demoDisclaimer: "Demo illustrativa · Nessun dato letto",
    demoPreviewTag: "Azione demo",
    playLabel: "Avvia",
    pauseLabel: "Pausa",
    replayLabel: "Rivedi",
    stageLabels: ["1. Piano", "2. Cambio", "3. Proposta", "4. OK", "5. Fatto"],
    coachName: "Coach IA Ciclismo",
    discardLabel: "Mantieni",
    confirmLabel: "Conferma",
    confirmedLabel: "Confermato (demo)",
    waitingLabel: "In attesa",
    restLabel: "Riposo",
    noLoadLabel: "Nessun carico",
    draftBadge: "Bozza",
    updatedBadge: "Aggiornato",
    confirmBoundaryNote: "Demo: nell’app il calendario cambia solo dopo la tua conferma.",
    ctaLabel: "Crea il mio piano reale",
    viewPhasesLabel: "Vedi riferimento fasi",
  },
};

const BARS_THRESHOLD = [28, 42, 86, 38, 88, 38, 86, 30] as const;
export const CYCLING_WED_PLANNED_BARS = [32, 48, 52, 50, 52, 48, 46, 30] as const;
export const CYCLING_WED_ACTUAL_BARS = [38, 72, 94, 68, 96, 82, 92, 54] as const;
const BARS_AEROBIC = CYCLING_WED_PLANNED_BARS;
const BARS_GROUP_SPIKE = CYCLING_WED_ACTUAL_BARS;
const BARS_TEMPO_CLIMB = [34, 58, 74, 78, 52, 76, 80, 34] as const;
const BARS_RECOVERY = [24, 34, 38, 36, 38, 34, 30, 22] as const;
const BARS_LONG = [36, 54, 58, 62, 56, 60, 54, 38] as const;
const BARS_LONG_TEMPO = [36, 54, 72, 74, 54, 74, 56, 36] as const;

const SCENARIOS_ZH: readonly [CyclingAnimationScenario, CyclingAnimationScenario] = [
  {
    id: "extra-ride",
    tabLabel: "周三团骑 · 每周 5 天",
    tabLabelShort: "周三团骑",
    goalPill: "100 km 骑行赛",
    availabilityPill: "每周能骑 5 天",
    scheduleCaption: "周一至周日 · 5 堂骑行课",
    mobileCaption: "100 km 目标 · 本周关键 3 天",
    stageMessage: [
      "按你的 FTP 和每周 5 天空档排好本周 100 km 课表。",
      "周三团骑强度远超原计划有氧，连顶三天高强容易过载。",
      "建议把周四爬坡改轻松恢复骑，留力保住周六 100 km 长骑。",
      "需由你点确认，系统才会把周四草案写入日历。",
      "周四已原位更新为轻松恢复骑，周六 100 km 长骑保持不变。",
    ],
    pendingCountLabel: "待确认 · 1 项调整",
    confirmedToast: "周四已更新为轻松恢复骑",
    days: [
      { id: "mon", dayShort: "周一" },
      {
        id: "tue",
        dayShort: "周二",
        planned: { title: "FTP 阈值间歇", tag: "阈值", intensityBars: BARS_THRESHOLD, zoneTone: "threshold" },
      },
      {
        id: "wed",
        dayShort: "周三",
        mobileFocus: true,
        planned: { title: "轻松有氧骑", tag: "有氧", intensityBars: BARS_AEROBIC, zoneTone: "aerobic" },
        actualEvent: { badge: "负荷超预期", title: "高强度团骑", detail: "高于原计划有氧", intensityBars: BARS_GROUP_SPIKE },
      },
      {
        id: "thu",
        dayShort: "周四",
        mobileFocus: true,
        planned: { title: "节奏爬坡课", tag: "爬坡", intensityBars: BARS_TEMPO_CLIMB, zoneTone: "tempo" },
        proposed: { title: "轻松恢复骑", tag: "恢复", intensityBars: BARS_RECOVERY, zoneTone: "recovery" },
      },
      { id: "fri", dayShort: "周五" },
      {
        id: "sat",
        dayShort: "周六",
        mobileFocus: true,
        planned: { title: "100 km 长骑", tag: "耐力", intensityBars: BARS_LONG, zoneTone: "aerobic" },
        protectedBadge: "核心保留",
      },
      {
        id: "sun",
        dayShort: "周日",
        planned: { title: "轻松恢复骑", tag: "恢复", intensityBars: BARS_RECOVERY, zoneTone: "recovery" },
      },
    ],
  },
  {
    id: "busy-week",
    tabLabel: "周四加班 · 每周 3 天",
    tabLabelShort: "周四加班",
    goalPill: "100 km 骑行赛",
    availabilityPill: "原计划每周 3 天",
    scheduleCaption: "原计划 3 堂骑行课",
    adjustedScheduleCaption: "调整后 2 堂骑行 · 周四休息",
    mobileCaption: "100 km 目标 · 本周 3 天安排",
    stageMessage: [
      "按你的 100 km 目标和每周 3 天空档排好本周课表。",
      "周四临时加班没空练，工作日只剩周二有完整时间。",
      "建议周四改为休息不硬补，周六长骑加入两段节奏刺激。",
      "需由你点确认，系统才会把周四与周六调整写入日历。",
      "已更新为本周 2 堂骑行：周四休息，周六核心长骑稳住。",
    ],
    pendingCountLabel: "待确认 · 2 项调整",
    confirmedToast: "周四改休息 · 周六已更新",
    days: [
      { id: "mon", dayShort: "周一" },
      {
        id: "tue",
        dayShort: "周二",
        mobileFocus: true,
        planned: { title: "稳态有氧骑", tag: "有氧", intensityBars: BARS_AEROBIC, zoneTone: "aerobic" },
        protectedBadge: "照常完成",
      },
      { id: "wed", dayShort: "周三" },
      {
        id: "thu",
        dayShort: "周四",
        mobileFocus: true,
        planned: { title: "FTP 阈值课", tag: "阈值", intensityBars: BARS_THRESHOLD, zoneTone: "threshold" },
        actualEvent: { badge: "临时加班", title: "周四无空档", detail: "可练时间缩短" },
        proposed: { title: "改为休息日", tag: "无骑行", isRest: true, zoneTone: "recovery" },
      },
      { id: "fri", dayShort: "周五" },
      {
        id: "sat",
        dayShort: "周六",
        mobileFocus: true,
        planned: { title: "耐力长骑", tag: "耐力", intensityBars: BARS_LONG, zoneTone: "aerobic" },
        proposed: { title: "长骑 + 节奏段", tag: "耐力+节奏", intensityBars: BARS_LONG_TEMPO, zoneTone: "tempo" },
        protectedBadge: "核心保留",
      },
      { id: "sun", dayShort: "周日" },
    ],
  },
];

const SCENARIOS_ZH_HANT: readonly [CyclingAnimationScenario, CyclingAnimationScenario] = [
  {
    id: "extra-ride",
    tabLabel: "週三團騎 · 每週 5 天",
    tabLabelShort: "週三團騎",
    goalPill: "100 km 騎行賽",
    availabilityPill: "每週能騎 5 天",
    scheduleCaption: "週一至週日 · 5 堂騎行課",
    mobileCaption: "100 km 目標 · 本週關鍵 3 天",
    stageMessage: [
      "依你的 FTP 與每週 5 天空檔排好本週 100 km 課表。",
      "週三團騎強度遠超原計畫有氧，連三天高強度容易過載。",
      "建議把週四爬坡改輕鬆恢復騎，留力保住週六 100 km 長騎。",
      "須由你點確認，系統才會把週四草案寫入日曆。",
      "週四已原位更新為輕鬆恢復騎，週六 100 km 長騎保持不變。",
    ],
    pendingCountLabel: "待確認 · 1 項調整",
    confirmedToast: "週四已更新為輕鬆恢復騎",
    days: [
      { id: "mon", dayShort: "週一" },
      {
        id: "tue",
        dayShort: "週二",
        planned: { title: "FTP 閾值間歇", tag: "閾值", intensityBars: BARS_THRESHOLD, zoneTone: "threshold" },
      },
      {
        id: "wed",
        dayShort: "週三",
        mobileFocus: true,
        planned: { title: "輕鬆有氧騎", tag: "有氧", intensityBars: BARS_AEROBIC, zoneTone: "aerobic" },
        actualEvent: { badge: "負荷超預期", title: "高強度團騎", detail: "高於原計畫有氧", intensityBars: BARS_GROUP_SPIKE },
      },
      {
        id: "thu",
        dayShort: "週四",
        mobileFocus: true,
        planned: { title: "節奏爬坡課", tag: "爬坡", intensityBars: BARS_TEMPO_CLIMB, zoneTone: "tempo" },
        proposed: { title: "輕鬆恢復騎", tag: "恢復", intensityBars: BARS_RECOVERY, zoneTone: "recovery" },
      },
      { id: "fri", dayShort: "週五" },
      {
        id: "sat",
        dayShort: "週六",
        mobileFocus: true,
        planned: { title: "100 km 長騎", tag: "耐力", intensityBars: BARS_LONG, zoneTone: "aerobic" },
        protectedBadge: "核心保留",
      },
      {
        id: "sun",
        dayShort: "週日",
        planned: { title: "輕鬆恢復騎", tag: "恢復", intensityBars: BARS_RECOVERY, zoneTone: "recovery" },
      },
    ],
  },
  {
    id: "busy-week",
    tabLabel: "週四加班 · 每週 3 天",
    tabLabelShort: "週四加班",
    goalPill: "100 km 騎行賽",
    availabilityPill: "原計畫每週 3 天",
    scheduleCaption: "原計畫 3 堂騎行課",
    adjustedScheduleCaption: "調整後 2 堂騎行 · 週四休息",
    mobileCaption: "100 km 目標 · 本週 3 天安排",
    stageMessage: [
      "依你的 100 km 目標與每週 3 天空檔排好本週課表。",
      "週四臨時加班沒空練，平日只剩週二有完整時間。",
      "建議週四改為休息不硬補，週六長騎加入兩段節奏刺激。",
      "須由你點確認，系統才會把週四與週六調整寫入日曆。",
      "已更新為本週 2 堂騎行：週四休息，週六核心長騎穩住。",
    ],
    pendingCountLabel: "待確認 · 2 項調整",
    confirmedToast: "週四改休息 · 週六已更新",
    days: [
      { id: "mon", dayShort: "週一" },
      {
        id: "tue",
        dayShort: "週二",
        mobileFocus: true,
        planned: { title: "穩態有氧騎", tag: "有氧", intensityBars: BARS_AEROBIC, zoneTone: "aerobic" },
        protectedBadge: "照常完成",
      },
      { id: "wed", dayShort: "週三" },
      {
        id: "thu",
        dayShort: "週四",
        mobileFocus: true,
        planned: { title: "FTP 閾值課", tag: "閾值", intensityBars: BARS_THRESHOLD, zoneTone: "threshold" },
        actualEvent: { badge: "臨時加班", title: "週四無空檔", detail: "可練時間縮短" },
        proposed: { title: "改為休息日", tag: "無騎行", isRest: true, zoneTone: "recovery" },
      },
      { id: "fri", dayShort: "週五" },
      {
        id: "sat",
        dayShort: "週六",
        mobileFocus: true,
        planned: { title: "耐力長騎", tag: "耐力", intensityBars: BARS_LONG, zoneTone: "aerobic" },
        proposed: { title: "長騎 + 節奏段", tag: "耐力+節奏", intensityBars: BARS_LONG_TEMPO, zoneTone: "tempo" },
        protectedBadge: "核心保留",
      },
      { id: "sun", dayShort: "週日" },
    ],
  },
];

const SCENARIOS_EN: readonly [CyclingAnimationScenario, CyclingAnimationScenario] = [
  {
    id: "extra-ride",
    tabLabel: "Hard Wed · 5d",
    goalPill: "100 km event",
    availabilityPill: "5 ride days/wk",
    scheduleCaption: "Mon–Sun · 5 planned rides",
    mobileCaption: "100 km goal · 3 key days",
    stageMessage: [
      "Scheduled around your FTP and 5 available ride days.",
      "Wednesday’s group ride spiked well above planned Z2.",
      "Swap Thursday’s climb to an easy spin so Saturday’s 100 km stays strong.",
      "Only updates after you confirm the proposed draft.",
      "Thursday updated to Easy recovery spin; Saturday’s 100 km stays intact.",
    ],
    pendingCountLabel: "Pending · 1 change",
    confirmedToast: "Thu updated to Easy recovery",
    days: [
      { id: "mon", dayShort: "Mon" },
      {
        id: "tue",
        dayShort: "Tue",
        planned: { title: "FTP threshold", tag: "Z4", intensityBars: BARS_THRESHOLD, zoneTone: "threshold" },
      },
      {
        id: "wed",
        dayShort: "Wed",
        mobileFocus: true,
        planned: { title: "Easy aerobic", tag: "Z2", intensityBars: BARS_AEROBIC, zoneTone: "aerobic" },
        actualEvent: { badge: "Load spike", title: "Hard group ride", detail: "Above Z2 plan", intensityBars: BARS_GROUP_SPIKE },
      },
      {
        id: "thu",
        dayShort: "Thu",
        mobileFocus: true,
        planned: { title: "Tempo climb", tag: "Z3/4", intensityBars: BARS_TEMPO_CLIMB, zoneTone: "tempo" },
        proposed: { title: "Easy recovery", tag: "Z1/2", intensityBars: BARS_RECOVERY, zoneTone: "recovery" },
      },
      { id: "fri", dayShort: "Fri" },
      {
        id: "sat",
        dayShort: "Sat",
        mobileFocus: true,
        planned: { title: "100 km ride", tag: "Long", intensityBars: BARS_LONG, zoneTone: "aerobic" },
        protectedBadge: "Kept",
      },
      {
        id: "sun",
        dayShort: "Sun",
        planned: { title: "Easy spin", tag: "Z1", intensityBars: BARS_RECOVERY, zoneTone: "recovery" },
      },
    ],
  },
  {
    id: "busy-week",
    tabLabel: "Overtime · 3d",
    goalPill: "100 km event",
    availabilityPill: "3 planned days/wk",
    scheduleCaption: "Originally 3 rides",
    adjustedScheduleCaption: "Adjusted to 2 rides · Thu rest",
    mobileCaption: "100 km goal · 3-day week",
    stageMessage: [
      "Scheduled around your 100 km goal and 3 available days.",
      "Thursday overtime trims your mid-week riding window.",
      "Shift Thursday to a rest day and add tempo blocks to Saturday’s long ride.",
      "Only updates after you confirm both proposed edits.",
      "Updated to 2 rides this week: Thursday rests, Saturday stays strong.",
    ],
    pendingCountLabel: "Pending · 2 changes",
    confirmedToast: "Thu rest · Sat updated",
    days: [
      { id: "mon", dayShort: "Mon" },
      {
        id: "tue",
        dayShort: "Tue",
        mobileFocus: true,
        planned: { title: "Steady aerobic", tag: "Z2", intensityBars: BARS_AEROBIC, zoneTone: "aerobic" },
        protectedBadge: "On track",
      },
      { id: "wed", dayShort: "Wed" },
      {
        id: "thu",
        dayShort: "Thu",
        mobileFocus: true,
        planned: { title: "FTP threshold", tag: "Z4", intensityBars: BARS_THRESHOLD, zoneTone: "threshold" },
        actualEvent: { badge: "Overtime", title: "No ride window", detail: "Weekday trimmed" },
        proposed: { title: "Rest day", tag: "No ride", isRest: true, zoneTone: "recovery" },
      },
      { id: "fri", dayShort: "Fri" },
      {
        id: "sat",
        dayShort: "Sat",
        mobileFocus: true,
        planned: { title: "Long ride", tag: "Long", intensityBars: BARS_LONG, zoneTone: "aerobic" },
        proposed: { title: "Long + tempo", tag: "Long+Z3", intensityBars: BARS_LONG_TEMPO, zoneTone: "tempo" },
        protectedBadge: "Kept",
      },
      { id: "sun", dayShort: "Sun" },
    ],
  },
];

type LocalizedPatch = {
  daysShort: readonly [string, string, string, string, string, string, string];
  s1Tab: string;
  s1Goal: string;
  s1Avail: string;
  s1Cap: string;
  s1MobCap: string;
  s1Msgs: readonly [string, string, string, string, string];
  s1Pending: string;
  s1Toast: string;
  s1Tue: string;
  s1WedPlan: string;
  s1WedBadge: string;
  s1WedActual: string;
  s1ThuPlan: string;
  s1ThuProp: string;
  s1Sat: string;
  s1Sun: string;
  s1Prot: string;
  s2Tab: string;
  s2Avail: string;
  s2Cap: string;
  s2AdjCap: string;
  s2MobCap: string;
  s2Msgs: readonly [string, string, string, string, string];
  s2Pending: string;
  s2Toast: string;
  s2ThuBadge: string;
  s2ThuEvent: string;
  s2ThuProp: string;
  s2SatProp: string;
};

const PATCHES: Record<string, LocalizedPatch> = {
  ja: {
    daysShort: ["月", "火", "水", "木", "金", "土", "日"],
    s1Tab: "水曜高負荷 · 5日",
    s1Goal: "100 km ライド",
    s1Avail: "週 5 日",
    s1Cap: "月〜日 · 5 本のライド",
    s1MobCap: "100 km 目標 · 主要 3 日",
    s1Msgs: [
      "FTP と週 5 日の予定に合わせて今週を設計。",
      "水曜のグループ走が予定の有酸素を大きく超過。",
      "木曜の登坂を回復走へ下げ、土曜 100 km を守る提案。",
      "あなたの確定操作で初めてカレンダーへ反映されます。",
      "木曜を軽い回復走へ更新、土曜 100 km はそのまま維持。",
    ],
    s1Pending: "確認待ち · 1 件",
    s1Toast: "木曜を回復走へ更新",
    s1Tue: "FTP 閾値",
    s1WedPlan: "軽い有酸素",
    s1WedBadge: "負荷超過",
    s1WedActual: "高強度グループ走",
    s1ThuPlan: "登坂テンポ",
    s1ThuProp: "軽い回復走",
    s1Sat: "100 km ロング",
    s1Sun: "ほぐし走",
    s1Prot: "維持",
    s2Tab: "木曜残業 · 3日",
    s2Avail: "元の予定 週3日",
    s2Cap: "元の予定 3 本",
    s2AdjCap: "調整後 2 本 · 木曜休養",
    s2MobCap: "100 km 目標 · 3 日構成",
    s2Msgs: [
      "100 km 目標と週 3 日の空きに合わせて配置。",
      "木曜の残業で平日の練習枠がなくなりました。",
      "木曜は休養にし、土曜ロングへテンポ区間を統合提案。",
      "あなたの確定操作で木曜・土曜が更新されます。",
      "週 2 本へ更新完了：木曜休養、土曜主練を確保。",
    ],
    s2Pending: "確認待ち · 2 件",
    s2Toast: "木曜休養・土曜更新済み",
    s2ThuBadge: "残業",
    s2ThuEvent: "練習枠なし",
    s2ThuProp: "休養日へ変更",
    s2SatProp: "ロング＋テンポ",
  },
  ko: {
    daysShort: ["월", "화", "수", "목", "금", "토", "일"],
    s1Tab: "수요 고강도 · 5일",
    s1Goal: "100 km 대회",
    s1Avail: "주 5일",
    s1Cap: "월–일 · 5회 라이딩",
    s1MobCap: "100 km 목표 · 핵심 3일",
    s1Msgs: [
      "FTP와 주 5일 일정에 맞춰 이번 주를 배정했습니다.",
      "수요일 그룹 라이딩 강도가 계획보다 크게 올라갔습니다.",
      "목요일 업힐을 회복 라이딩으로 낮춰 토요일 100 km를 지킵니다.",
      "사용자가 확인을 눌러야 캘린더에 반영됩니다.",
      "목요일이 회복 라이딩으로 반영되었고 토요일 100 km는 유지됩니다.",
    ],
    s1Pending: "확인 대기 · 1건",
    s1Toast: "목요일 회복 라이딩 반영",
    s1Tue: "FTP 역치",
    s1WedPlan: "가벼운 유산소",
    s1WedBadge: "부하 초과",
    s1WedActual: "고강도 그룹 라이딩",
    s1ThuPlan: "업힐 템포",
    s1ThuProp: "가벼운 회복",
    s1Sat: "100 km 장거리",
    s1Sun: "회복 라이딩",
    s1Prot: "유지",
    s2Tab: "목요 야근 · 3일",
    s2Avail: "기존 주 3일",
    s2Cap: "기존 3회 라이딩",
    s2AdjCap: "조정 후 2회 · 목요일 휴식",
    s2MobCap: "100 km 목표 · 3일 일정",
    s2Msgs: [
      "100 km 목표와 주 3일 일정에 맞춰 배정했습니다.",
      "목요일 야근으로 평일 훈련 시간이 사라졌습니다.",
      "목요일은 휴식으로 두고 토요일 장거리에 템포 구간을 더합니다.",
      "사용자가 확인을 눌러야 변경이 적용됩니다.",
      "이번 주 2회 라이딩으로 반영: 목요일 휴식, 토요일 장거리 유지.",
    ],
    s2Pending: "확인 대기 · 2건",
    s2Toast: "목요일 휴식 · 토요일 반영",
    s2ThuBadge: "야근",
    s2ThuEvent: "시간 부족",
    s2ThuProp: "휴식일로 조정",
    s2SatProp: "장거리 + 템포",
  },
  de: {
    daysShort: ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"],
    s1Tab: "Mi hart · 5T",
    s1Goal: "100-km-Ziel",
    s1Avail: "5 Radtage",
    s1Cap: "Mo–So · 5 Fahrten",
    s1MobCap: "100 km · 3 Schlüsseltage",
    s1Msgs: [
      "Woche rund um FTP und 5 verfügbare Radtage geplant.",
      "Mittwochsrunde war deutlich härter als geplant.",
      "Donnerstag auf lockeres Rollen senken, Samstag 100 km schützen.",
      "Änderung wird erst nach deiner Bestätigung übernommen.",
      "Donnerstag auf Rollen aktualisiert; Samstag 100 km bleibt geschützt.",
    ],
    s1Pending: "Offen · 1 Änderung",
    s1Toast: "Do auf Rollen aktualisiert",
    s1Tue: "FTP-Schwelle",
    s1WedPlan: "Locker aerob",
    s1WedBadge: "Last höher",
    s1WedActual: "Harte Gruppe",
    s1ThuPlan: "Bergtempo",
    s1ThuProp: "Lockeres Rollen",
    s1Sat: "100 km Langfahrt",
    s1Sun: "Ausrollen",
    s1Prot: "Geschützt",
    s2Tab: "Do Arbeit · 3T",
    s2Avail: "Geplant 3 Tage",
    s2Cap: "Geplant 3 Fahrten",
    s2AdjCap: "Neu: 2 Fahrten · Do Ruhetag",
    s2MobCap: "100 km · 3-Tage-Woche",
    s2Msgs: [
      "Auf 100-km-Ziel und 3 Radtage abgestimmt.",
      "Überstunden streichen das Zeitfenster am Donnerstag.",
      "Donnerstag wird Ruhetag; Samstag übernimmt zwei Tempoblöcke.",
      "Kalender ändert sich erst nach deiner Bestätigung.",
      "Auf 2 Fahrten angepasst: Do Ruhetag, Sa bleibt stark.",
    ],
    s2Pending: "Offen · 2 Änderungen",
    s2Toast: "Do Ruhetag · Sa aktualisiert",
    s2ThuBadge: "Überstunden",
    s2ThuEvent: "Keine Zeit",
    s2ThuProp: "Ruhetag",
    s2SatProp: "Lang + Tempo",
  },
  fr: {
    daysShort: ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"],
    s1Tab: "Mer dur · 5j",
    s1Goal: "Sortie 100 km",
    s1Avail: "5 jours/sem.",
    s1Cap: "Lun–Dim · 5 sorties",
    s1MobCap: "100 km · 3 jours clés",
    s1Msgs: [
      "Semaine calée sur votre FTP et 5 jours disponibles.",
      "La sortie de mercredi a été bien plus dure que prévu.",
      "Passer jeudi en récupération pour préserver les 100 km samedi.",
      "Le calendrier ne change qu’après votre confirmation.",
      "Jeudi passé en récupération ; les 100 km samedi restent intacts.",
    ],
    s1Pending: "À valider · 1",
    s1Toast: "Jeudi passé en récup.",
    s1Tue: "Seuil FTP",
    s1WedPlan: "Endurance",
    s1WedBadge: "Charge +",
    s1WedActual: "Groupe intense",
    s1ThuPlan: "Tempo côte",
    s1ThuProp: "Récupération",
    s1Sat: "Sortie 100 km",
    s1Sun: "Décrassage",
    s1Prot: "Gardée",
    s2Tab: "Jeu travail · 3j",
    s2Avail: "Prévu 3 jours",
    s2Cap: "Prévu 3 sorties",
    s2AdjCap: "Ajusté : 2 sorties · Jeu repos",
    s2MobCap: "100 km · 3 jours",
    s2Msgs: [
      "Calé sur 100 km et 3 jours disponibles.",
      "Les heures sup suppriment votre créneau de jeudi.",
      "Jeudi passe en repos et samedi intègre deux blocs tempo.",
      "Validation requise avant toute mise à jour.",
      "Ajusté à 2 sorties : jeudi repos, samedi reste solide.",
    ],
    s2Pending: "À valider · 2",
    s2Toast: "Jeu repos · Sam à jour",
    s2ThuBadge: "Travail",
    s2ThuEvent: "Pas de créneau",
    s2ThuProp: "Jour de repos",
    s2SatProp: "Long + tempo",
  },
  es: {
    daysShort: ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"],
    s1Tab: "Mié duro · 5d",
    s1Goal: "Ruta 100 km",
    s1Avail: "5 días/sem.",
    s1Cap: "Lun–Dom · 5 salidas",
    s1MobCap: "100 km · 3 días clave",
    s1Msgs: [
      "Organizado según tu FTP y 5 días libres.",
      "La salida del miércoles fue mucho más dura de lo previsto.",
      "Suaviza el jueves a recuperación para proteger los 100 km del sábado.",
      "Solo se actualiza cuando confirmas la propuesta.",
      "Jueves actualizado a recuperación; los 100 km del sábado siguen fijos.",
    ],
    s1Pending: "Pendiente · 1",
    s1Toast: "Jueves en recuperación",
    s1Tue: "Umbral FTP",
    s1WedPlan: "Aeróbico",
    s1WedBadge: "Carga alta",
    s1WedActual: "Grupal dura",
    s1ThuPlan: "Tempo subida",
    s1ThuProp: "Recuperación",
    s1Sat: "Fondo 100 km",
    s1Sun: "Soltura",
    s1Prot: "Protegida",
    s2Tab: "Jue trabajo · 3d",
    s2Avail: "Plan de 3 días",
    s2Cap: "Plan de 3 salidas",
    s2AdjCap: "Ajustado: 2 salidas · Jue descanso",
    s2MobCap: "100 km · 3 días",
    s2Msgs: [
      "Organizado para 100 km con 3 días libres.",
      "Las horas extra dejan sin hueco el jueves.",
      "Jueves pasa a descanso y sábado suma dos bloques tempo.",
      "Solo se aplica tras tu confirmación.",
      "Ajustado a 2 salidas: jueves descanso, sábado mantiene el estímulo.",
    ],
    s2Pending: "Pendiente · 2",
    s2Toast: "Jue descanso · Sáb al día",
    s2ThuBadge: "Trabajo",
    s2ThuEvent: "Sin tiempo",
    s2ThuProp: "Descanso",
    s2SatProp: "Fondo + tempo",
  },
  "pt-BR": {
    daysShort: ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"],
    s1Tab: "Qua forte · 5d",
    s1Goal: "Pedal 100 km",
    s1Avail: "5 dias/sem.",
    s1Cap: "Seg–Dom · 5 pedais",
    s1MobCap: "100 km · 3 dias-chave",
    s1Msgs: [
      "Montado no seu FTP e 5 dias disponíveis.",
      "O pedal de quarta foi bem mais forte que o previsto.",
      "Troque quinta por giro leve para proteger os 100 km de sábado.",
      "Só atualiza depois que você confirmar.",
      "Quinta atualizada para giro leve; 100 km de sábado mantidos.",
    ],
    s1Pending: "Pendente · 1",
    s1Toast: "Quinta em giro leve",
    s1Tue: "Limiar FTP",
    s1WedPlan: "Aeróbico",
    s1WedBadge: "Carga alta",
    s1WedActual: "Grupo forte",
    s1ThuPlan: "Tempo subida",
    s1ThuProp: "Giro leve",
    s1Sat: "Longo 100 km",
    s1Sun: "Soltura",
    s1Prot: "Mantido",
    s2Tab: "Qui trabalho · 3d",
    s2Avail: "Plano de 3 dias",
    s2Cap: "Plano de 3 pedais",
    s2AdjCap: "Ajustado: 2 pedais · Qui descanso",
    s2MobCap: "100 km · 3 dias",
    s2Msgs: [
      "Montado para 100 km com 3 dias livres.",
      "Hora extra tirou a janela de treino na quinta.",
      "Quinta vira descanso e sábado ganha dois blocos de tempo.",
      "Só salva após sua confirmação.",
      "Ajustado para 2 pedais: quinta descanso, sábado forte.",
    ],
    s2Pending: "Pendente · 2",
    s2Toast: "Qui descanso · Sáb atualizado",
    s2ThuBadge: "Trabalho",
    s2ThuEvent: "Sem janela",
    s2ThuProp: "Descanso",
    s2SatProp: "Longo + tempo",
  },
  it: {
    daysShort: ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"],
    s1Tab: "Mer duro · 5g",
    s1Goal: "Uscita 100 km",
    s1Avail: "5 giorni/sett.",
    s1Cap: "Lun–Dom · 5 uscite",
    s1MobCap: "100 km · 3 giorni chiave",
    s1Msgs: [
      "Impostato su FTP e 5 giorni disponibili.",
      "L’uscita di mercoledì è stata molto più dura del previsto.",
      "Sposta giovedì su scarico agile per salvare i 100 km di sabato.",
      "Si aggiorna solo dopo la tua conferma.",
      "Giovedì aggiornato a scarico; i 100 km di sabato restano protetti.",
    ],
    s1Pending: "Da confermare · 1",
    s1Toast: "Giovedì su scarico agile",
    s1Tue: "Soglia FTP",
    s1WedPlan: "Aerobico",
    s1WedBadge: "Carico +",
    s1WedActual: "Gruppo duro",
    s1ThuPlan: "Medio salita",
    s1ThuProp: "Scarico agile",
    s1Sat: "Lungo 100 km",
    s1Sun: "Sgambata",
    s1Prot: "Protetta",
    s2Tab: "Gio lavoro · 3g",
    s2Avail: "Piano 3 giorni",
    s2Cap: "Piano 3 uscite",
    s2AdjCap: "Aggiornato: 2 uscite · Gio riposo",
    s2MobCap: "100 km · 3 giorni",
    s2Msgs: [
      "Calibrato sui 100 km con 3 giorni liberi.",
      "Gli straordinari tolgono la finestra di giovedì.",
      "Giovedì diventa riposo e sabato integra due blocchi medi.",
      "Conferma richiesta prima di aggiornare.",
      "Aggiornato a 2 uscite: giovedì riposo, sabato confermato.",
    ],
    s2Pending: "Da confermare · 2",
    s2Toast: "Gio riposo · Sab aggiornato",
    s2ThuBadge: "Lavoro",
    s2ThuEvent: "Nessuno spazio",
    s2ThuProp: "Riposo",
    s2SatProp: "Lungo + medio",
  },
};

function buildPatchedScenarios(p: LocalizedPatch): readonly [CyclingAnimationScenario, CyclingAnimationScenario] {
  const [mon, tue, wed, thu, fri, sat, sun] = p.daysShort;
  return [
    {
      id: "extra-ride",
      tabLabel: p.s1Tab,
      goalPill: p.s1Goal,
      availabilityPill: p.s1Avail,
      scheduleCaption: p.s1Cap,
      mobileCaption: p.s1MobCap,
      stageMessage: p.s1Msgs,
      pendingCountLabel: p.s1Pending,
      confirmedToast: p.s1Toast,
      days: [
        { id: "mon", dayShort: mon },
        { id: "tue", dayShort: tue, planned: { title: p.s1Tue, tag: "Z4", intensityBars: BARS_THRESHOLD, zoneTone: "threshold" } },
        {
          id: "wed",
          dayShort: wed,
          mobileFocus: true,
          planned: { title: p.s1WedPlan, tag: "Z2", intensityBars: BARS_AEROBIC, zoneTone: "aerobic" },
          actualEvent: { badge: p.s1WedBadge, title: p.s1WedActual, detail: p.s1WedBadge, intensityBars: BARS_GROUP_SPIKE },
        },
        {
          id: "thu",
          dayShort: thu,
          mobileFocus: true,
          planned: { title: p.s1ThuPlan, tag: "Z3/4", intensityBars: BARS_TEMPO_CLIMB, zoneTone: "tempo" },
          proposed: { title: p.s1ThuProp, tag: "Z1/2", intensityBars: BARS_RECOVERY, zoneTone: "recovery" },
        },
        { id: "fri", dayShort: fri },
        {
          id: "sat",
          dayShort: sat,
          mobileFocus: true,
          planned: { title: p.s1Sat, tag: "Long", intensityBars: BARS_LONG, zoneTone: "aerobic" },
          protectedBadge: p.s1Prot,
        },
        { id: "sun", dayShort: sun, planned: { title: p.s1Sun, tag: "Z1", intensityBars: BARS_RECOVERY, zoneTone: "recovery" } },
      ],
    },
    {
      id: "busy-week",
      tabLabel: p.s2Tab,
      goalPill: p.s1Goal,
      availabilityPill: p.s2Avail,
      scheduleCaption: p.s2Cap,
      adjustedScheduleCaption: p.s2AdjCap,
      mobileCaption: p.s2MobCap,
      stageMessage: p.s2Msgs,
      pendingCountLabel: p.s2Pending,
      confirmedToast: p.s2Toast,
      days: [
        { id: "mon", dayShort: mon },
        { id: "tue", dayShort: tue, mobileFocus: true, planned: { title: p.s1WedPlan, tag: "Z2", intensityBars: BARS_AEROBIC, zoneTone: "aerobic" }, protectedBadge: p.s1Prot },
        { id: "wed", dayShort: wed },
        {
          id: "thu",
          dayShort: thu,
          mobileFocus: true,
          planned: { title: p.s1Tue, tag: "Z4", intensityBars: BARS_THRESHOLD, zoneTone: "threshold" },
          actualEvent: { badge: p.s2ThuBadge, title: p.s2ThuEvent, detail: p.s2ThuBadge },
          proposed: { title: p.s2ThuProp, tag: "—", isRest: true, zoneTone: "recovery" },
        },
        { id: "fri", dayShort: fri },
        {
          id: "sat",
          dayShort: sat,
          mobileFocus: true,
          planned: { title: p.s1Sat, tag: "Long", intensityBars: BARS_LONG, zoneTone: "aerobic" },
          proposed: { title: p.s2SatProp, tag: "Long+Z3", intensityBars: BARS_LONG_TEMPO, zoneTone: "tempo" },
          protectedBadge: p.s1Prot,
        },
        { id: "sun", dayShort: sun },
      ],
    },
  ];
}

export function getCyclingAnimationCopy(lang: string): CyclingAnimationCopy {
  const chrome = CHROME_BY_LOCALE[lang] ?? CHROME_BY_LOCALE.en;
  const scenarios =
    lang === "zh"
      ? SCENARIOS_ZH
      : lang === "zh-hant"
        ? SCENARIOS_ZH_HANT
        : PATCHES[lang]
          ? buildPatchedScenarios(PATCHES[lang])
          : SCENARIOS_EN;
  return {
    ...chrome,
    scenarios,
  };
}

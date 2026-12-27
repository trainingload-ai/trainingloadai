import type { EndurancePlanHubSlug } from "@/lib/endurance-plan-hubs";

export type DemoDiscipline = "bike" | "swim" | "run" | "brick" | "recovery";

export type DemoDaySession = {
  id: string;
  day: string;
  discipline: DemoDiscipline;
  disciplineLabel: string;
  title: string;
  role: string;
  roleWhenChanged?: string;
  changed?: {
    toDiscipline: DemoDiscipline;
    toDisciplineLabel: string;
    toTitle: string;
    toRole: string;
  };
};

export type DemoAthleteProfile = {
  id: "steady" | "ambitious";
  label: string;
  scheduleScope: string;
  baselineSummary: string;
  days: readonly DemoDaySession[];
  triggerSignal: string;
  changeHeadline: string;
  coachReason: string;
};

export type SportAdaptiveDemoCopy = {
  seeDemoCta: string;
  demoDisclaimer: string;
  sharedGoal: string;
  profileGroupLabel: string;
  scenarioGroupLabel: string;
  baselineToggle: string;
  changeToggle: string;
  resetLabel: string;
  pendingBadge: string;
  beforeLabel: string;
  afterLabel: string;
  confirmNote: string;
  ctaLabel: string;
  profiles: readonly [DemoAthleteProfile, DemoAthleteProfile];
};

type DemoChromeLabels = Pick<
  SportAdaptiveDemoCopy,
  | "seeDemoCta"
  | "demoDisclaimer"
  | "profileGroupLabel"
  | "scenarioGroupLabel"
  | "baselineToggle"
  | "resetLabel"
  | "pendingBadge"
  | "beforeLabel"
  | "afterLabel"
  | "confirmNote"
  | "ctaLabel"
>;

const CHROME_BY_LOCALE: Record<string, DemoChromeLabels> = {
  en: {
    seeDemoCta: "See how the coach adapts",
    demoDisclaimer: "Sample · No visitor data read",
    profileGroupLabel: "Switch your weekly availability",
    scenarioGroupLabel: "Compare baseline vs. coach adjustment",
    baselineToggle: "Original plan",
    resetLabel: "Reset",
    pendingBadge: "Pending confirmation",
    beforeLabel: "Planned",
    afterLabel: "Coach draft",
    confirmNote: "In the app, your live calendar only updates after you confirm.",
    ctaLabel: "Build my real plan in app",
  },
  zh: {
    seeDemoCta: "看教练怎么调课",
    demoDisclaimer: "示例 · 不读取访客数据",
    profileGroupLabel: "切换你的训练条件",
    scenarioGroupLabel: "对比原计划与调整建议",
    baselineToggle: "原计划",
    resetLabel: "重置",
    pendingBadge: "待本人确认",
    beforeLabel: "原计划",
    afterLabel: "调整建议",
    confirmNote: "在应用中，所有调整均需你本人确认后才会写入日历。",
    ctaLabel: "去应用中生成我的计划",
  },
  "zh-hant": {
    seeDemoCta: "看教練怎麼調課",
    demoDisclaimer: "範例 · 不讀取訪客資料",
    profileGroupLabel: "切換你的訓練條件",
    scenarioGroupLabel: "對比原計畫與調整建議",
    baselineToggle: "原計畫",
    resetLabel: "重設",
    pendingBadge: "待本人確認",
    beforeLabel: "原計畫",
    afterLabel: "調整建議",
    confirmNote: "在應用程式中，所有調整皆須由你確認後才會寫入日曆。",
    ctaLabel: "前往應用程式產生我的計畫",
  },
  ja: {
    seeDemoCta: "調整の例を見る",
    demoDisclaimer: "デモ · 訪問者データは読み取りません",
    profileGroupLabel: "練習できる日数を切り替え",
    scenarioGroupLabel: "元の計画と調整案を比較",
    baselineToggle: "元の計画",
    resetLabel: "リセット",
    pendingBadge: "本人確認待ち",
    beforeLabel: "元の予定",
    afterLabel: "調整案",
    confirmNote: "アプリでは、あなたが確認した後にのみカレンダーが更新されます。",
    ctaLabel: "アプリで自分の計画を作る",
  },
  ko: {
    seeDemoCta: "코치 조정 예시 보기",
    demoDisclaimer: "예시 · 방문자 데이터를 읽지 않습니다",
    profileGroupLabel: "주간 훈련 조건 전환",
    scenarioGroupLabel: "원래 계획과 조정안 비교",
    baselineToggle: "원래 계획",
    resetLabel: "초기화",
    pendingBadge: "본인 확인 대기",
    beforeLabel: "기존 계획",
    afterLabel: "조정 제안",
    confirmNote: "앱에서는 사용자가 확인한 뒤에만 캘린더가 업데이트됩니다.",
    ctaLabel: "앱에서 내 플랜 만들기",
  },
  de: {
    seeDemoCta: "So passt der Coach an",
    demoDisclaimer: "Beispiel · Keine Besucherdaten gelesen",
    profileGroupLabel: "Wochenumfang wechseln",
    scenarioGroupLabel: "Originalplan vs. Anpassung",
    baselineToggle: "Originalplan",
    resetLabel: "Zurücksetzen",
    pendingBadge: "Wartet auf Bestätigung",
    beforeLabel: "Geplant",
    afterLabel: "Vorschlag",
    confirmNote: "In der App wird dein Kalender erst nach deiner Bestätigung aktualisiert.",
    ctaLabel: "Meinen echten Plan erstellen",
  },
  fr: {
    seeDemoCta: "Voir comment le coach adapte",
    demoDisclaimer: "Exemple · Aucune donnée lue",
    profileGroupLabel: "Changer votre disponibilité",
    scenarioGroupLabel: "Plan initial vs ajustement",
    baselineToggle: "Plan initial",
    resetLabel: "Réinitialiser",
    pendingBadge: "À confirmer",
    beforeLabel: "Prévu",
    afterLabel: "Ajustement",
    confirmNote: "Dans l’app, votre calendrier ne change qu’après votre confirmation.",
    ctaLabel: "Créer mon vrai plan",
  },
  es: {
    seeDemoCta: "Ver cómo ajusta el coach",
    demoDisclaimer: "Ejemplo · Sin datos del visitante",
    profileGroupLabel: "Cambiar disponibilidad semanal",
    scenarioGroupLabel: "Plan original vs ajuste",
    baselineToggle: "Plan original",
    resetLabel: "Restablecer",
    pendingBadge: "Pendiente de confirmar",
    beforeLabel: "Planificado",
    afterLabel: "Ajuste",
    confirmNote: "En la app, tu calendario solo se actualiza cuando confirmas.",
    ctaLabel: "Crear mi plan real en la app",
  },
  "pt-BR": {
    seeDemoCta: "Ver como o treinador ajusta",
    demoDisclaimer: "Exemplo · Sem leitura de dados",
    profileGroupLabel: "Trocar disponibilidade semanal",
    scenarioGroupLabel: "Plano original vs ajuste",
    baselineToggle: "Plano original",
    resetLabel: "Redefinir",
    pendingBadge: "Aguardando confirmação",
    beforeLabel: "Planejado",
    afterLabel: "Ajuste",
    confirmNote: "No app, seu calendário só muda depois da sua confirmação.",
    ctaLabel: "Criar meu plano real no app",
  },
  it: {
    seeDemoCta: "Guarda come adatta il coach",
    demoDisclaimer: "Esempio · Nessun dato letto",
    profileGroupLabel: "Cambia disponibilità settimanale",
    scenarioGroupLabel: "Piano iniziale vs aggiustamento",
    baselineToggle: "Piano iniziale",
    resetLabel: "Ripristina",
    pendingBadge: "In attesa di conferma",
    beforeLabel: "Pianificato",
    afterLabel: "Proposta",
    confirmNote: "Nell’app il calendario si aggiorna solo dopo la tua conferma.",
    ctaLabel: "Crea il mio piano reale",
  },
};

type SportDemoContent = {
  sharedGoal: string;
  changeToggle: string;
  profiles: readonly [DemoAthleteProfile, DemoAthleteProfile];
};

const SPORT_CONTENT_ZH: Record<EndurancePlanHubSlug, SportDemoContent> = {
  "cycling-training-plan": {
    sharedGoal: "同一目标：备战 100 km 骑行赛",
    changeToggle: "周三临时多骑了一场高强度团骑",
    profiles: [
      {
        id: "steady",
        label: "每周能骑 3 天",
        scheduleScope: "本周 3 堂完整课表",
        baselineSummary: "周二稳态有氧打底，周四练 FTP 阈值，周六保住一次耐力长骑。",
        triggerSignal: "周三多骑了一场高强度团骑",
        changeHeadline: "周四：FTP 阈值分段课 → 轻松恢复骑",
        coachReason:
          "周三多骑了一场，连续两天上强度容易过载；先把周四阈值课改成轻松骑，留力保住周六耐力长骑。",
        days: [
          { id: "tue", day: "周二", discipline: "bike", disciplineLabel: "骑行", title: "稳态有氧骑", role: "打好有氧基础" },
          {
            id: "thu",
            day: "周四",
            discipline: "bike",
            disciplineLabel: "骑行",
            title: "FTP 阈值分段课",
            role: "核心强度课",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "恢复骑",
              toTitle: "轻松恢复骑",
              toRole: "缓和疲劳，保住周末长骑",
            },
          },
          { id: "sat", day: "周六", discipline: "bike", disciplineLabel: "骑行", title: "耐力长骑", role: "重点保留" },
        ],
      },
      {
        id: "ambitious",
        label: "每周能骑 5 天",
        scheduleScope: "本周 5 堂完整课表",
        baselineSummary: "周二阈值、周三有氧、周四节奏爬坡，周末连排 100 km 耐力长骑与周日轻松骑。",
        triggerSignal: "周三有氧骑变成高强度团骑",
        changeHeadline: "周四：节奏爬坡课 → 低强度有氧骑",
        coachReason:
          "周二刚练完阈值、周三又顶了高强度团骑，把周四节奏爬坡降为低强度有氧，避免连骑三天高强，保住周六 100 km 长骑。",
        days: [
          { id: "tue", day: "周二", discipline: "bike", disciplineLabel: "骑行", title: "FTP 阈值间歇", role: "维持阈值能力" },
          { id: "wed", day: "周三", discipline: "bike", disciplineLabel: "骑行", title: "轻松有氧骑", role: "稳住有氧量", roleWhenChanged: "实际骑成高强度团骑" },
          {
            id: "thu",
            day: "周四",
            discipline: "bike",
            disciplineLabel: "骑行",
            title: "节奏爬坡课",
            role: "爬坡节奏刺激",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "有氧",
              toTitle: "低强度有氧骑",
              toRole: "避免连续三天高强度",
            },
          },
          { id: "sat", day: "周六", discipline: "bike", disciplineLabel: "骑行", title: "100 km 耐力长骑", role: "重点保留" },
          { id: "sun", day: "周日", discipline: "recovery", disciplineLabel: "恢复骑", title: "轻松恢复骑", role: "温和放松双腿" },
        ],
      },
    ],
  },
  "ironman-70-3-training-plan": {
    sharedGoal: "同一目标：完成 IRONMAN 70.3",
    changeToggle: "周六 90 km 长骑比原计划更累",
    profiles: [
      {
        id: "steady",
        label: "每周练 6 堂（首场 70.3）",
        scheduleScope: "本周关键课（节选 4 堂）",
        baselineSummary: "游骑跑均衡分配，周三稳态游泳、周四室内骑行，周末连排长骑与耐力跑。",
        triggerSignal: "周六 90 km 长骑消耗高于预期",
        changeHeadline: "周日：耐力长跑 → 缩短为轻松有氧跑",
        coachReason:
          "游骑跑共用同一份恢复能力；周六长骑消耗偏大，周日先把长跑缩短改轻松，保留周三游泳与周四骑行节奏。",
        days: [
          { id: "wed", day: "周三", discipline: "swim", disciplineLabel: "游泳", title: "连续有氧泳", role: "稳住 1.9 km 节奏" },
          { id: "thu", day: "周四", discipline: "bike", disciplineLabel: "骑行", title: "室内稳态骑行", role: "可控骑行负荷" },
          { id: "sat", day: "周六", discipline: "bike", disciplineLabel: "骑行", title: "70.3 长距离骑行", role: "核心骑行课", roleWhenChanged: "实际消耗高于预期" },
          {
            id: "sun",
            day: "周日",
            discipline: "run",
            disciplineLabel: "跑步",
            title: "耐力长跑",
            role: "半马耐力累积",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "轻松跑",
              toTitle: "缩短为轻松有氧跑",
              toRole: "减轻疲劳腿的下肢冲击",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "每周练 8 堂（有铁三基础）",
        scheduleScope: "本周关键课（节选 4 堂）",
        baselineSummary: "周二公开水域节奏游、周四甜区巡航骑，周六长骑演练补给，周日练骑后节奏跑。",
        triggerSignal: "周六长骑配速偏快，疲劳抬升",
        changeHeadline: "周日：含提速段砖式跑 → 纯轻松有氧跑",
        coachReason:
          "周六长骑已经给出足够刺激，撤掉周日骑后提速段改为纯轻松跑，避免下肢过载，保住下周二游泳与周四巡航骑。",
        days: [
          { id: "tue", day: "周二", discipline: "swim", disciplineLabel: "游泳", title: "公开水域节奏游", role: "巩固巡航配速" },
          { id: "thu", day: "周四", discipline: "bike", disciplineLabel: "骑行", title: "70.3 甜区巡航骑", role: "维持气动姿态" },
          { id: "sat", day: "周六", discipline: "bike", disciplineLabel: "骑行", title: "长骑 + 补给演练", role: "比赛强度模拟", roleWhenChanged: "实际强度高于预期" },
          {
            id: "sun",
            day: "周日",
            discipline: "brick",
            disciplineLabel: "砖式跑",
            title: "耐力跑含赛速提速段",
            role: "疲劳腿配速适应",
            changed: {
              toDiscipline: "run",
              toDisciplineLabel: "轻松跑",
              toTitle: "纯轻松有氧跑（取消提速段）",
              toRole: "保护下肢恢复与下周质量课",
            },
          },
        ],
      },
    ],
  },
  "olympic-triathlon-training-plan": {
    sharedGoal: "同一目标：完成奥运距离铁人三项",
    changeToggle: "周四临时加班，没时间练",
    profiles: [
      {
        id: "steady",
        label: "每周练 5 天（工作日偏忙）",
        scheduleScope: "本周关键课（节选 4 堂）",
        baselineSummary: "周二练游泳技术与 CSS，周四练 40 km 节奏骑，周末耐力骑行配周日轻松游。",
        triggerSignal: "周四临时加班无法训练",
        changeHeadline: "周四改休息 · 周六耐力骑 → 紧凑骑跑衔接课",
        coachReason:
          "周四没空就不强行补课；把周六耐力骑整合为一次紧凑骑跑衔接课，同时保留周二技术游和周日恢复游。",
        days: [
          { id: "tue", day: "周二", discipline: "swim", disciplineLabel: "游泳", title: "技术 + CSS 节奏游", role: "重点保留" },
          {
            id: "thu",
            day: "周四",
            discipline: "bike",
            disciplineLabel: "骑行",
            title: "40 km 节奏骑行",
            role: "工作日主力骑行",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "休息",
              toTitle: "调整为休息日",
              toRole: "顺应日程，不熬夜硬补",
            },
          },
          {
            id: "sat",
            day: "周六",
            discipline: "bike",
            disciplineLabel: "骑行",
            title: "耐力骑行",
            role: "单项目骑行",
            changed: {
              toDiscipline: "brick",
              toDisciplineLabel: "骑跑衔接",
              toTitle: "紧凑骑跑衔接课",
              toRole: "一次练到 40 km→10 km 转换",
            },
          },
          { id: "sun", day: "周日", discipline: "swim", disciplineLabel: "游泳", title: "轻松恢复游", role: "保留低冲击恢复" },
        ],
      },
      {
        id: "ambitious",
        label: "每周练 6 天（想提 10 km 跑速）",
        scheduleScope: "本周关键课（节选 4 堂）",
        baselineSummary: "周二 CSS 阈值游、周四骑行间歇、周六骑跑衔接课、周日 10 km 阈值跑。",
        triggerSignal: "周四临时加班缺练一堂骑行",
        changeHeadline: "周四改休息 · 周日 10 km 阈值跑 → 轻松有氧跑",
        coachReason:
          "周四缺练后不把三项强度全堆到周末；完整保住周二游泳与周六骑跑衔接主课，周日 10 km 阈值跑降为轻松跑。",
        days: [
          { id: "tue", day: "周二", discipline: "swim", disciplineLabel: "游泳", title: "CSS 阈值主项游", role: "重点保留" },
          {
            id: "thu",
            day: "周四",
            discipline: "bike",
            disciplineLabel: "骑行",
            title: "骑行阈值间歇",
            role: "周中骑行强度",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "休息",
              toTitle: "调整为休息日",
              toRole: "不把缺课硬塞进周末",
            },
          },
          { id: "sat", day: "周六", discipline: "brick", disciplineLabel: "骑跑衔接", title: "奥运距离骑跑衔接课", role: "核心主课保留" },
          {
            id: "sun",
            day: "周日",
            discipline: "run",
            disciplineLabel: "跑步",
            title: "10 km 阈值跑",
            role: "高强度跑课",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "轻松跑",
              toTitle: "改为轻松有氧跑",
              toRole: "避免周末连续两天高强度",
            },
          },
        ],
      },
    ],
  },
  "swim-training-plan": {
    sharedGoal: "同一目标：提升 1500 m 持续游速",
    changeToggle: "本周只能下水 2 天",
    profiles: [
      {
        id: "steady",
        label: "平时每周游 3 天",
        scheduleScope: "本周 3 次完整安排（调整后下水 2 天）",
        baselineSummary: "周二轻松有氧游、周四 CSS 阈值主项、周六连续耐力游，共 3 次下水。",
        triggerSignal: "本周可下水天数由 3 天减为 2 天",
        changeHeadline: "周二并入技术热身 · 取消周六下水 · 保住周四 CSS",
        coachReason:
          "本周只有周二和周四能下水，把关键技术热身并进周二有氧游，完整保住周四 CSS 主项，周六改为简短肩背拉伸不硬补距离。",
        days: [
          {
            id: "tue",
            day: "周二",
            discipline: "swim",
            disciplineLabel: "游泳",
            title: "轻松有氧游",
            role: "稳住有氧节奏",
            changed: {
              toDiscipline: "swim",
              toDisciplineLabel: "游泳",
              toTitle: "技术热身 + 有氧游",
              toRole: "一堂课兼顾动作与有氧",
            },
          },
          { id: "thu", day: "周四", discipline: "swim", disciplineLabel: "游泳", title: "CSS 阈值主项", role: "核心主课保留" },
          {
            id: "sat",
            day: "周六",
            discipline: "swim",
            disciplineLabel: "游泳",
            title: "连续耐力游",
            role: "延长连续划水",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "陆上/休息",
              toTitle: "取消下水 · 简短肩背拉伸",
              toRole: "不靠单次猛堆距离凑周量",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "平时每周游 4 天",
        scheduleScope: "本周 4 次完整安排（调整后下水 2 天）",
        baselineSummary: "周一技术打腿、周三连续节奏游、周五 CSS 阈值主项、周日长游，共 4 次下水。",
        triggerSignal: "本周可下水天数由 4 天减为 2 天",
        changeHeadline: "取消周一与周日下水 · 保住周三节奏游与周五 CSS",
        coachReason:
          "本周仅剩周三、周五两次下水，优先删去周一分解课与周日长游，把两次机会留给连续节奏游和核心 CSS 主项。",
        days: [
          {
            id: "mon",
            day: "周一",
            discipline: "swim",
            disciplineLabel: "游泳",
            title: "技术分解与打腿",
            role: "动作细节练习",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "休息",
              toTitle: "取消下水",
              toRole: "把下水次数留给关键主课",
            },
          },
          { id: "wed", day: "周三", discipline: "swim", disciplineLabel: "游泳", title: "连续节奏游", role: "重点保留" },
          { id: "fri", day: "周五", discipline: "swim", disciplineLabel: "游泳", title: "CSS 阈值主项", role: "核心主课保留" },
          {
            id: "sun",
            day: "周日",
            discipline: "swim",
            disciplineLabel: "游泳",
            title: "公开水域 / 长距离游",
            role: "耐力拉长",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "顺延",
              toTitle: "顺延至下周 · 保持恢复",
              toRole: "下周恢复频次后再接续",
            },
          },
        ],
      },
    ],
  },
};

const SPORT_CONTENT_ZH_HANT: Record<EndurancePlanHubSlug, SportDemoContent> = {
  "cycling-training-plan": {
    sharedGoal: "同一目標：備戰 100 km 騎行賽",
    changeToggle: "週三臨時多騎一場高強度團騎",
    profiles: [
      {
        id: "steady",
        label: "每週能騎 3 天",
        scheduleScope: "本週 3 堂完整課表",
        baselineSummary: "週二穩態有氧打底，週四練 FTP 閾值，週六保住一次耐力長騎。",
        triggerSignal: "週三多騎了一場高強度團騎",
        changeHeadline: "週四：FTP 閾值分段課 → 輕鬆恢復騎",
        coachReason:
          "週三多騎了一場，連兩天上強度容易過載；先把週四閾值課改成輕鬆騎，留力保住週六耐力長騎。",
        days: [
          { id: "tue", day: "週二", discipline: "bike", disciplineLabel: "騎行", title: "穩態有氧騎", role: "打好有氧基礎" },
          {
            id: "thu",
            day: "週四",
            discipline: "bike",
            disciplineLabel: "騎行",
            title: "FTP 閾值分段課",
            role: "核心強度課",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "恢復騎",
              toTitle: "輕鬆恢復騎",
              toRole: "緩和疲勞，保住週末長騎",
            },
          },
          { id: "sat", day: "週六", discipline: "bike", disciplineLabel: "騎行", title: "耐力長騎", role: "重點保留" },
        ],
      },
      {
        id: "ambitious",
        label: "每週能騎 5 天",
        scheduleScope: "本週 5 堂完整課表",
        baselineSummary: "週二閾值、週三有氧、週四節奏爬坡，週末連排 100 km 耐力長騎與週日輕鬆騎。",
        triggerSignal: "週三有氧騎變成高強度團騎",
        changeHeadline: "週四：節奏爬坡課 → 低強度有氧騎",
        coachReason:
          "週二剛練完閾值、週三又加了高強度團騎，把週四節奏爬坡降為低強度有氧，避免連三天高強度，保住週六 100 km 長騎。",
        days: [
          { id: "tue", day: "週二", discipline: "bike", disciplineLabel: "騎行", title: "FTP 閾值間歇", role: "維持閾值能力" },
          { id: "wed", day: "週三", discipline: "bike", disciplineLabel: "騎行", title: "輕鬆有氧騎", role: "穩住有氧量", roleWhenChanged: "實際騎成高強度團騎" },
          {
            id: "thu",
            day: "週四",
            discipline: "bike",
            disciplineLabel: "騎行",
            title: "節奏爬坡課",
            role: "爬坡節奏刺激",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "有氧",
              toTitle: "低強度有氧騎",
              toRole: "避免連續三天高強度",
            },
          },
          { id: "sat", day: "週六", discipline: "bike", disciplineLabel: "騎行", title: "100 km 耐力長騎", role: "重點保留" },
          { id: "sun", day: "週日", discipline: "recovery", disciplineLabel: "恢復騎", title: "輕鬆恢復騎", role: "溫和放鬆雙腿" },
        ],
      },
    ],
  },
  "ironman-70-3-training-plan": {
    sharedGoal: "同一目標：完成 IRONMAN 70.3",
    changeToggle: "週六 90 km 長騎比原計畫更累",
    profiles: [
      {
        id: "steady",
        label: "每週練 6 堂（首場 70.3）",
        scheduleScope: "本週關鍵課（節選 4 堂）",
        baselineSummary: "游騎跑均衡分配，週三穩態游泳、週四室內騎行，週末連排長騎與耐力跑。",
        triggerSignal: "週六 90 km 長騎消耗高於預期",
        changeHeadline: "週日：耐力長跑 → 縮短為輕鬆有氧跑",
        coachReason:
          "游騎跑共用同一份恢復能力；週六長騎消耗偏大，週日先把長跑縮短改輕鬆，保留週三游泳與週四騎行節奏。",
        days: [
          { id: "wed", day: "週三", discipline: "swim", disciplineLabel: "游泳", title: "連續有氧泳", role: "穩住 1.9 km 節奏" },
          { id: "thu", day: "週四", discipline: "bike", disciplineLabel: "騎行", title: "室內穩態騎行", role: "可控騎行負荷" },
          { id: "sat", day: "週六", discipline: "bike", disciplineLabel: "騎行", title: "70.3 長距離騎行", role: "核心騎行課", roleWhenChanged: "實際消耗高於預期" },
          {
            id: "sun",
            day: "週日",
            discipline: "run",
            disciplineLabel: "跑步",
            title: "耐力長跑",
            role: "半馬耐力累積",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "輕鬆跑",
              toTitle: "縮短為輕鬆有氧跑",
              toRole: "減輕疲勞腿的下肢衝擊",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "每週練 8 堂（有鐵三基礎）",
        scheduleScope: "本週關鍵課（節選 4 堂）",
        baselineSummary: "週二公開水域節奏游、週四甜區巡航騎，週六長騎演練補給，週日練騎後節奏跑。",
        triggerSignal: "週六長騎配速偏快，疲勞抬升",
        changeHeadline: "週日：含提速段磚式跑 → 純輕鬆有氧跑",
        coachReason:
          "週六長騎已有足夠刺激，撤掉週日騎後提速段改為純輕鬆跑，避免下肢過載，保住下週二游泳與週四巡航騎。",
        days: [
          { id: "tue", day: "週二", discipline: "swim", disciplineLabel: "游泳", title: "公開水域節奏游", role: "鞏固巡航配速" },
          { id: "thu", day: "週四", discipline: "bike", disciplineLabel: "騎行", title: "70.3 甜區巡航騎", role: "維持氣動姿態" },
          { id: "sat", day: "週六", discipline: "bike", disciplineLabel: "騎行", title: "長騎 + 補給演練", role: "比賽強度模擬", roleWhenChanged: "實際強度高於預期" },
          {
            id: "sun",
            day: "週日",
            discipline: "brick",
            disciplineLabel: "磚式跑",
            title: "耐力跑含賽速提速段",
            role: "疲勞腿配速適應",
            changed: {
              toDiscipline: "run",
              toDisciplineLabel: "輕鬆跑",
              toTitle: "純輕鬆有氧跑（取消提速段）",
              toRole: "保護下肢恢復與下週品質課",
            },
          },
        ],
      },
    ],
  },
  "olympic-triathlon-training-plan": {
    sharedGoal: "同一目標：完成奧運距離鐵人三項",
    changeToggle: "週四臨時加班，沒時間練",
    profiles: [
      {
        id: "steady",
        label: "每週練 5 天（平日偏忙）",
        scheduleScope: "本週關鍵課（節選 4 堂）",
        baselineSummary: "週二練游泳技術與 CSS，週四練 40 km 節奏騎，週末耐力騎行配週日輕鬆游。",
        triggerSignal: "週四臨時加班無法訓練",
        changeHeadline: "週四改休息 · 週六耐力騎 → 緊湊騎跑銜接課",
        coachReason:
          "週四沒空就不強行補課；把週六耐力騎整合為一次緊湊騎跑銜接課，同時保留週二技術游和週日恢復游。",
        days: [
          { id: "tue", day: "週二", discipline: "swim", disciplineLabel: "游泳", title: "技術 + CSS 節奏游", role: "重點保留" },
          {
            id: "thu",
            day: "週四",
            discipline: "bike",
            disciplineLabel: "騎行",
            title: "40 km 節奏騎行",
            role: "平日主力騎行",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "休息",
              toTitle: "調整為休息日",
              toRole: "順應日程，不熬夜硬補",
            },
          },
          {
            id: "sat",
            day: "週六",
            discipline: "bike",
            disciplineLabel: "騎行",
            title: "耐力騎行",
            role: "單項目騎行",
            changed: {
              toDiscipline: "brick",
              toDisciplineLabel: "騎跑銜接",
              toTitle: "緊湊騎跑銜接課",
              toRole: "一次練到 40 km→10 km 轉換",
            },
          },
          { id: "sun", day: "週日", discipline: "swim", disciplineLabel: "游泳", title: "輕鬆恢復游", role: "保留低衝擊恢復" },
        ],
      },
      {
        id: "ambitious",
        label: "每週練 6 天（想提 10 km 跑速）",
        scheduleScope: "本週關鍵課（節選 4 堂）",
        baselineSummary: "週二 CSS 閾值游、週四騎行間歇、週六騎跑銜接課、週日 10 km 閾值跑。",
        triggerSignal: "週四臨時加班缺練一堂騎行",
        changeHeadline: "週四改休息 · 週日 10 km 閾值跑 → 輕鬆有氧跑",
        coachReason:
          "週四缺練後不把三項強度全堆到週末；完整保住週二游泳與週六騎跑銜接主課，週日 10 km 閾值跑降為輕鬆跑。",
        days: [
          { id: "tue", day: "週二", discipline: "swim", disciplineLabel: "游泳", title: "CSS 閾值主項游", role: "重點保留" },
          {
            id: "thu",
            day: "週四",
            discipline: "bike",
            disciplineLabel: "騎行",
            title: "騎行閾值間歇",
            role: "週中騎行強度",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "休息",
              toTitle: "調整為休息日",
              toRole: "不把缺課硬塞進週末",
            },
          },
          { id: "sat", day: "週六", discipline: "brick", disciplineLabel: "騎跑銜接", title: "奧運距離騎跑銜接課", role: "核心主課保留" },
          {
            id: "sun",
            day: "週日",
            discipline: "run",
            disciplineLabel: "跑步",
            title: "10 km 閾值跑",
            role: "高強度跑課",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "輕鬆跑",
              toTitle: "改為輕鬆有氧跑",
              toRole: "避免週末連兩天高強度",
            },
          },
        ],
      },
    ],
  },
  "swim-training-plan": {
    sharedGoal: "同一目標：提升 1500 m 持續游速",
    changeToggle: "本週只能下水 2 天",
    profiles: [
      {
        id: "steady",
        label: "平時每週游 3 天",
        scheduleScope: "本週 3 次完整安排（調整後下水 2 天）",
        baselineSummary: "週二輕鬆有氧游、週四 CSS 閾值主項、週六連續耐力游，共 3 次下水。",
        triggerSignal: "本週可下水天數由 3 天減為 2 天",
        changeHeadline: "週二併入技術熱身 · 取消週六下水 · 保住週四 CSS",
        coachReason:
          "本週只有週二和週四能下水，把關鍵技術熱身併進週二有氧游，完整保住週四 CSS 主項，週六改為簡短肩背伸展不硬補距離。",
        days: [
          {
            id: "tue",
            day: "週二",
            discipline: "swim",
            disciplineLabel: "游泳",
            title: "輕鬆有氧游",
            role: "穩住有氧節奏",
            changed: {
              toDiscipline: "swim",
              toDisciplineLabel: "游泳",
              toTitle: "技術熱身 + 有氧游",
              toRole: "一堂課兼顧動作與有氧",
            },
          },
          { id: "thu", day: "週四", discipline: "swim", disciplineLabel: "游泳", title: "CSS 閾值主項", role: "核心主課保留" },
          {
            id: "sat",
            day: "週六",
            discipline: "swim",
            disciplineLabel: "游泳",
            title: "連續耐力游",
            role: "延長連續划水",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "陸上／休息",
              toTitle: "取消下水 · 簡短肩背伸展",
              toRole: "不靠單次硬堆距離湊週量",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "平時每週游 4 天",
        scheduleScope: "本週 4 次完整安排（調整後下水 2 天）",
        baselineSummary: "週一技術打腿、週三連續節奏游、週五 CSS 閾值主項、週日長游，共 4 次下水。",
        triggerSignal: "本週可下水天數由 4 天減為 2 天",
        changeHeadline: "取消週一與週日下水 · 保住週三節奏游與週五 CSS",
        coachReason:
          "本週僅剩週三、週五兩次下水，優先刪去週一分解課與週日長游，把兩次機會留給連續節奏游與核心 CSS 主項。",
        days: [
          {
            id: "mon",
            day: "週一",
            discipline: "swim",
            disciplineLabel: "游泳",
            title: "技術分解與打腿",
            role: "動作細節練習",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "休息",
              toTitle: "取消下水",
              toRole: "把下水次數留給關鍵主課",
            },
          },
          { id: "wed", day: "週三", discipline: "swim", disciplineLabel: "游泳", title: "連續節奏游", role: "重點保留" },
          { id: "fri", day: "週五", discipline: "swim", disciplineLabel: "游泳", title: "CSS 閾值主項", role: "核心主課保留" },
          {
            id: "sun",
            day: "週日",
            discipline: "swim",
            disciplineLabel: "游泳",
            title: "公開水域／長距離游",
            role: "耐力拉長",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "順延",
              toTitle: "順延至下週 · 保持恢復",
              toRole: "下週恢復頻次後再接續",
            },
          },
        ],
      },
    ],
  },
};

const SPORT_CONTENT_EN: Record<EndurancePlanHubSlug, SportDemoContent> = {
  "cycling-training-plan": {
    sharedGoal: "Same goal: Prepare for a 100 km ride",
    changeToggle: "Extra hard Wednesday group ride",
    profiles: [
      {
        id: "steady",
        label: "Can ride 3 days/wk",
        scheduleScope: "Full 3-ride week",
        baselineSummary: "Tuesday steady base, Thursday FTP threshold, and Saturday endurance long ride.",
        triggerSignal: "Extra hard Wednesday group ride logged",
        changeHeadline: "Thu: FTP threshold → Easy recovery spin",
        coachReason:
          "With an extra hard ride on Wednesday, swapping Thursday’s threshold work to an easy spin protects Saturday’s endurance ride.",
        days: [
          { id: "tue", day: "Tue", discipline: "bike", disciplineLabel: "Bike", title: "Steady aerobic ride", role: "Build base" },
          {
            id: "thu",
            day: "Thu",
            discipline: "bike",
            disciplineLabel: "Bike",
            title: "FTP threshold intervals",
            role: "Key quality ride",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Recovery",
              toTitle: "Easy recovery spin",
              toRole: "Protect Saturday’s long ride",
            },
          },
          { id: "sat", day: "Sat", discipline: "bike", disciplineLabel: "Bike", title: "Endurance long ride", role: "Protected anchor" },
        ],
      },
      {
        id: "ambitious",
        label: "Can ride 5 days/wk",
        scheduleScope: "Full 5-ride week",
        baselineSummary: "Tuesday threshold, Wednesday aerobic, Thursday tempo climb, Saturday 100 km endurance, Sunday easy spin.",
        triggerSignal: "Wednesday aerobic turned into a hard group ride",
        changeHeadline: "Thu: Tempo climbing → Low-intensity aerobic",
        coachReason:
          "After Tuesday threshold and Wednesday’s hard group ride, dialing Thursday down to steady aerobic avoids three hard days straight and keeps Saturday’s 100 km ride strong.",
        days: [
          { id: "tue", day: "Tue", discipline: "bike", disciplineLabel: "Bike", title: "FTP threshold work", role: "Threshold focus" },
          { id: "wed", day: "Wed", discipline: "bike", disciplineLabel: "Bike", title: "Easy aerobic ride", role: "Steady mid-week base", roleWhenChanged: "Became hard group ride" },
          {
            id: "thu",
            day: "Thu",
            discipline: "bike",
            disciplineLabel: "Bike",
            title: "Tempo climbing ride",
            role: "Sustained tempo",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Aerobic",
              toTitle: "Low-intensity aerobic spin",
              toRole: "Avoid 3 hard days in a row",
            },
          },
          { id: "sat", day: "Sat", discipline: "bike", disciplineLabel: "Bike", title: "100 km endurance ride", role: "Protected anchor" },
          { id: "sun", day: "Sun", discipline: "recovery", disciplineLabel: "Recovery", title: "Easy recovery ride", role: "Flush legs" },
        ],
      },
    ],
  },
  "ironman-70-3-training-plan": {
    sharedGoal: "Same goal: Finish IRONMAN 70.3",
    changeToggle: "Saturday’s 90 km ride ran heavier than planned",
    profiles: [
      {
        id: "steady",
        label: "6 sessions/wk (first 70.3)",
        scheduleScope: "4 key sessions this week",
        baselineSummary: "Balanced swim, bike, and run anchored by Saturday’s long ride and Sunday’s endurance run.",
        triggerSignal: "Saturday’s 90 km ride cost more energy than planned",
        changeHeadline: "Sun: Endurance long run → Shortened easy aerobic run",
        coachReason:
          "Swim, bike, and run share one recovery budget—shortening Sunday’s run to easy aerobic protects your legs while keeping Wednesday swim and Thursday bike on track.",
        days: [
          { id: "wed", day: "Wed", discipline: "swim", disciplineLabel: "Swim", title: "Continuous aerobic swim", role: "1.9 km rhythm" },
          { id: "thu", day: "Thu", discipline: "bike", disciplineLabel: "Bike", title: "Controlled indoor bike", role: "Steady mid-week load" },
          { id: "sat", day: "Sat", discipline: "bike", disciplineLabel: "Bike", title: "70.3 endurance ride", role: "Key bike anchor", roleWhenChanged: "Ran heavier than planned" },
          {
            id: "sun",
            day: "Sun",
            discipline: "run",
            disciplineLabel: "Run",
            title: "Endurance long run",
            role: "Half-marathon base",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Easy run",
              toTitle: "Shortened easy aerobic run",
              toRole: "Limit impact on tired legs",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "8 sessions/wk (experienced)",
        scheduleScope: "4 key sessions this week",
        baselineSummary: "Tuesday open-water rhythm, Thursday 70.3 sweet-spot bike, Saturday fueling ride, Sunday race-pace brick run.",
        triggerSignal: "Fast Saturday long ride pushed fatigue higher",
        changeHeadline: "Sun: Brick run with surges → Pure easy aerobic run",
        coachReason:
          "Saturday already delivered strong bike stress—dropping the race-pace blocks on Sunday protects next week’s Tuesday swim and Thursday sweet-spot ride.",
        days: [
          { id: "tue", day: "Tue", discipline: "swim", disciplineLabel: "Swim", title: "Open-water rhythm swim", role: "Cruising pace" },
          { id: "thu", day: "Thu", discipline: "bike", disciplineLabel: "Bike", title: "70.3 sweet-spot cruise", role: "Aero durability" },
          { id: "sat", day: "Sat", discipline: "bike", disciplineLabel: "Bike", title: "Long ride + fueling test", role: "Race-day rehearsal", roleWhenChanged: "Higher load than planned" },
          {
            id: "sun",
            day: "Sun",
            discipline: "brick",
            disciplineLabel: "Brick run",
            title: "Long run with race-pace blocks",
            role: "Tired-leg pacing",
            changed: {
              toDiscipline: "run",
              toDisciplineLabel: "Easy run",
              toTitle: "Pure easy aerobic run (no surges)",
              toRole: "Protect lower-leg recovery",
            },
          },
        ],
      },
    ],
  },
  "olympic-triathlon-training-plan": {
    sharedGoal: "Same goal: Finish an Olympic Triathlon",
    changeToggle: "Thursday overtime leaves no time to train",
    profiles: [
      {
        id: "steady",
        label: "5 days/wk (busy weekdays)",
        scheduleScope: "4 key sessions this week",
        baselineSummary: "Tuesday technique/CSS swim, Thursday 40 km tempo bike, Saturday endurance bike, Sunday recovery swim.",
        triggerSignal: "Thursday session missed due to late work",
        changeHeadline: "Thu → Rest · Sat endurance bike → Compact bike-to-run brick",
        coachReason:
          "Instead of cramming missed Thursday work late at night, Saturday becomes a compact bike-to-run brick while Tuesday and Sunday swims stay intact.",
        days: [
          { id: "tue", day: "Tue", discipline: "swim", disciplineLabel: "Swim", title: "Technique + CSS rhythm", role: "Protected" },
          {
            id: "thu",
            day: "Thu",
            discipline: "bike",
            disciplineLabel: "Bike",
            title: "40 km tempo bike",
            role: "Weekday key ride",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Rest",
              toTitle: "Shifted to rest day",
              toRole: "Match schedule without forcing",
            },
          },
          {
            id: "sat",
            day: "Sat",
            discipline: "bike",
            disciplineLabel: "Bike",
            title: "Endurance bike",
            role: "Single-sport ride",
            changed: {
              toDiscipline: "brick",
              toDisciplineLabel: "Brick",
              toTitle: "Compact bike-to-run brick",
              toRole: "Rehearse 40 km → 10 km legs",
            },
          },
          { id: "sun", day: "Sun", discipline: "swim", disciplineLabel: "Swim", title: "Easy recovery swim", role: "Low-impact reset" },
        ],
      },
      {
        id: "ambitious",
        label: "6 days/wk (faster 10 km run)",
        scheduleScope: "4 key sessions this week",
        baselineSummary: "Tuesday CSS swim, Thursday bike intervals, Saturday Olympic brick, Sunday 10 km threshold run.",
        triggerSignal: "Thursday bike intervals missed due to overtime",
        changeHeadline: "Thu → Rest · Sun 10 km threshold run → Easy aerobic run",
        coachReason:
          "Avoid cramming every hard workout into the weekend—keep Tuesday swim and Saturday’s Olympic brick intact, and dial Sunday’s threshold run down to easy aerobic.",
        days: [
          { id: "tue", day: "Tue", discipline: "swim", disciplineLabel: "Swim", title: "CSS threshold main set", role: "Protected" },
          {
            id: "thu",
            day: "Thu",
            discipline: "bike",
            disciplineLabel: "Bike",
            title: "Bike threshold intervals",
            role: "Mid-week intensity",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Rest",
              toTitle: "Shifted to rest day",
              toRole: "Do not stack into weekend",
            },
          },
          { id: "sat", day: "Sat", discipline: "brick", disciplineLabel: "Brick", title: "Olympic bike-to-run brick", role: "Protected core workout" },
          {
            id: "sun",
            day: "Sun",
            discipline: "run",
            disciplineLabel: "Run",
            title: "10 km threshold run",
            role: "High-intensity run",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Easy run",
              toTitle: "Easy aerobic run",
              toRole: "Prevent back-to-back overload",
            },
          },
        ],
      },
    ],
  },
  "swim-training-plan": {
    sharedGoal: "Same goal: Improve 1500 m continuous pace",
    changeToggle: "Only 2 pool days available this week",
    profiles: [
      {
        id: "steady",
        label: "Usually swim 3 days/wk",
        scheduleScope: "Full 3-session week (2 pool days after tweak)",
        baselineSummary: "Tuesday easy aerobic swim, Thursday CSS threshold main set, and Saturday continuous endurance swim.",
        triggerSignal: "Pool access drops from 3 days to 2 days",
        changeHeadline: "Fold drills into Tue · Skip Sat pool · Keep Thu CSS",
        coachReason:
          "With only Tuesday and Thursday in the water, fold drills into Tuesday’s warm-up, protect Thursday’s CSS main set, and skip Saturday’s swim instead of forcing yardage.",
        days: [
          {
            id: "tue",
            day: "Tue",
            discipline: "swim",
            disciplineLabel: "Swim",
            title: "Easy aerobic swim",
            role: "Steady rhythm",
            changed: {
              toDiscipline: "swim",
              toDisciplineLabel: "Swim",
              toTitle: "Technique warm-up + aerobic swim",
              toRole: "Combine form and base work",
            },
          },
          { id: "thu", day: "Thu", discipline: "swim", disciplineLabel: "Swim", title: "CSS threshold main set", role: "Protected core set" },
          {
            id: "sat",
            day: "Sat",
            discipline: "swim",
            disciplineLabel: "Swim",
            title: "Continuous endurance swim",
            role: "Sustained stroke",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Dryland",
              toTitle: "Skip pool · Brief shoulder mobility",
              toRole: "Match schedule without cramming",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "Usually swim 4 days/wk",
        scheduleScope: "Full 4-session week (2 pool days after tweak)",
        baselineSummary: "Monday drills/kick, Wednesday continuous pace swim, Friday CSS threshold main set, and Sunday long swim.",
        triggerSignal: "Pool access drops from 4 days to 2 days",
        changeHeadline: "Skip Mon & defer Sun · Keep Wed pace & Fri CSS",
        coachReason:
          "With only Wednesday and Friday available, drop Monday drills and defer Sunday’s long swim so both pool days go to continuous pace and your core CSS set.",
        days: [
          {
            id: "mon",
            day: "Mon",
            discipline: "swim",
            disciplineLabel: "Swim",
            title: "Drills and kick mechanics",
            role: "Stroke refinement",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Rest",
              toTitle: "Skip pool session",
              toRole: "Save swims for core sets",
            },
          },
          { id: "wed", day: "Wed", discipline: "swim", disciplineLabel: "Swim", title: "Continuous pace swim", role: "Protected" },
          { id: "fri", day: "Fri", discipline: "swim", disciplineLabel: "Swim", title: "CSS threshold main set", role: "Protected core set" },
          {
            id: "sun",
            day: "Sun",
            discipline: "swim",
            disciplineLabel: "Swim",
            title: "Open-water / long swim",
            role: "Extended endurance",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Deferred",
              toTitle: "Defer to next week · Stay fresh",
              toRole: "Resume when pool access returns",
            },
          },
        ],
      },
    ],
  },
};

const SPORT_CONTENT_JA: Record<EndurancePlanHubSlug, SportDemoContent> = {
  "cycling-training-plan": {
    sharedGoal: "同じ目標：100 km ライド大会に向けて仕上げる",
    changeToggle: "水曜に予定外の高強度グループライドを追加",
    profiles: [
      {
        id: "steady",
        label: "週 3 日乗れる",
        scheduleScope: "今週の全 3 回メニュー",
        baselineSummary: "火曜は有酸素ベース、木曜は FTP 閾値、土曜にロングライドを確保。",
        triggerSignal: "水曜に高強度グループライドを追加",
        changeHeadline: "木曜：FTP 閾値 → 軽いリカバリー走",
        coachReason:
          "水曜に高強度が入ったため、連日の負荷を避けて木曜の閾値を軽い回復走に変更し、土曜のロングライドを守ります。",
        days: [
          { id: "tue", day: "火", discipline: "bike", disciplineLabel: "バイク", title: "有酸素ベース走", role: "基礎づくり" },
          {
            id: "thu",
            day: "木",
            discipline: "bike",
            disciplineLabel: "バイク",
            title: "FTP 閾値インターバル",
            role: "ポイント練",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "回復走",
              toTitle: "軽いリカバリー走",
              toRole: "土曜のロングを守る",
            },
          },
          { id: "sat", day: "土", discipline: "bike", disciplineLabel: "バイク", title: "ロングライド", role: "最優先で維持" },
        ],
      },
      {
        id: "ambitious",
        label: "週 5 日乗れる",
        scheduleScope: "今週の全 5 回メニュー",
        baselineSummary: "火曜閾値、水曜有酸素、木曜テンポ登坂、土曜 100 km ロング、日曜軽い回復走。",
        triggerSignal: "水曜の有酸素走が高強度ライドに変化",
        changeHeadline: "木曜：テンポ登坂 → 低強度有酸素走",
        coachReason:
          "火・水と強度が続いたため木曜のテンポ登坂を低強度に落とし、3日連続の高強度を避けて土曜の 100 km ロングを守ります。",
        days: [
          { id: "tue", day: "火", discipline: "bike", disciplineLabel: "バイク", title: "FTP 閾値インターバル", role: "閾値強化" },
          { id: "wed", day: "水", discipline: "bike", disciplineLabel: "バイク", title: "軽い有酸素走", role: "有酸素ベース", roleWhenChanged: "実際は高強度グループ走" },
          {
            id: "thu",
            day: "木",
            discipline: "bike",
            disciplineLabel: "バイク",
            title: "テンポ登坂ライド",
            role: "登坂テンポ",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "有酸素",
              toTitle: "低強度有酸素走",
              toRole: "3日連続の高強度を回避",
            },
          },
          { id: "sat", day: "土", discipline: "bike", disciplineLabel: "バイク", title: "100 km ロングライド", role: "最優先で維持" },
          { id: "sun", day: "日", discipline: "recovery", disciplineLabel: "回復走", title: "軽いほぐし走", role: "脚をリセット" },
        ],
      },
    ],
  },
  "ironman-70-3-training-plan": {
    sharedGoal: "同じ目標：IRONMAN 70.3 完走",
    changeToggle: "土曜の 90 km ロング走が想定より重かった",
    profiles: [
      {
        id: "steady",
        label: "週 6 回（初 70.3）",
        scheduleScope: "今週の主要 4 セッション",
        baselineSummary: "水曜スイム・木曜インドアバイクに加え、週末にロングライドとロング走を配置。",
        triggerSignal: "土曜 90 km バイクの消耗が想定以上",
        changeHeadline: "日曜：ロング走 → 短めのイージーラン",
        coachReason:
          "3種目で回復余力は共通です。日曜のロング走を短めのイージーランに調整し、水曜スイムと木曜バイクの流れを守ります。",
        days: [
          { id: "wed", day: "水", discipline: "swim", disciplineLabel: "スイム", title: "連続有酸素スイム", role: "1.9 km のリズム" },
          { id: "thu", day: "木", discipline: "bike", disciplineLabel: "バイク", title: "一定強度インドア走", role: "安定した平日負荷" },
          { id: "sat", day: "土", discipline: "bike", disciplineLabel: "バイク", title: "70.3 ロングライド", role: "週の主軸バイク", roleWhenChanged: "想定より高負荷" },
          {
            id: "sun",
            day: "日",
            discipline: "run",
            disciplineLabel: "ラン",
            title: "ロング走",
            role: "ハーフの持久力",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "イージー",
              toTitle: "短めのイージーランへ",
              toRole: "疲労脚への衝撃を軽減",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "週 8 回（経験者）",
        scheduleScope: "今週の主要 4 セッション",
        baselineSummary: "火曜リズム泳・木曜スイートスポット走、土曜補給テスト走、日曜レースペース込みブリック走。",
        triggerSignal: "土曜バイクのペースが上がり疲労が増加",
        changeHeadline: "日曜：レースペース込み走 → 純イージーラン",
        coachReason:
          "土曜のバイクで十分な刺激が入ったため、日曜のペースアップ区間を外してイージーランにし、次週の主要練を守ります。",
        days: [
          { id: "tue", day: "火", discipline: "swim", disciplineLabel: "スイム", title: "オープンウォーターリズム泳", role: "巡航ペース" },
          { id: "thu", day: "木", discipline: "bike", disciplineLabel: "バイク", title: "70.3 スイートスポット走", role: "エアロ維持" },
          { id: "sat", day: "土", discipline: "bike", disciplineLabel: "バイク", title: "ロング走＋補給テスト", role: "大会シミュレーション", roleWhenChanged: "想定より高強度" },
          {
            id: "sun",
            day: "日",
            discipline: "brick",
            disciplineLabel: "ブリック",
            title: "レースペース込みロング走",
            role: "疲労時のペース維持",
            changed: {
              toDiscipline: "run",
              toDisciplineLabel: "イージー",
              toTitle: "純イージー有酸素ラン（ペースアップなし）",
              toRole: "下肢の回復を優先",
            },
          },
        ],
      },
    ],
  },
  "olympic-triathlon-training-plan": {
    sharedGoal: "同じ目標：オリンピックディスタンス完走",
    changeToggle: "木曜に残業が入り練習時間が取れない",
    profiles: [
      {
        id: "steady",
        label: "週 5 日（平日多忙）",
        scheduleScope: "今週の主要 4 セッション",
        baselineSummary: "火曜技術＋CSS スイム、木曜 40 km テンポ走、土曜有酸素バイク、日曜イージースイム。",
        triggerSignal: "木曜が残業で練習不可に",
        changeHeadline: "木曜を休養に · 土曜バイク → 短いバイク→ラン移行練",
        coachReason:
          "木曜の未実施を無理に詰め込まず、土曜を短いバイク→ランのブリックに統合し、火曜と日曜のスイムを維持します。",
        days: [
          { id: "tue", day: "火", discipline: "swim", disciplineLabel: "スイム", title: "技術＋CSS リズム泳", role: "維持" },
          {
            id: "thu",
            day: "木",
            discipline: "bike",
            disciplineLabel: "バイク",
            title: "40 km テンポ走",
            role: "平日のポイント練",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "休養",
              toTitle: "休養日へ変更",
              toRole: "予定に合わせて無理しない",
            },
          },
          {
            id: "sat",
            day: "土",
            discipline: "bike",
            disciplineLabel: "バイク",
            title: "有酸素バイク",
            role: "単独ライド",
            changed: {
              toDiscipline: "brick",
              toDisciplineLabel: "ブリック",
              toTitle: "短いバイク→ラン移行練",
              toRole: "40 km→10 km の切替を確認",
            },
          },
          { id: "sun", day: "日", discipline: "swim", disciplineLabel: "スイム", title: "イージー回復スイム", role: "低衝撃リカバリー" },
        ],
      },
      {
        id: "ambitious",
        label: "週 6 日（10 km 走力重視）",
        scheduleScope: "今週の主要 4 セッション",
        baselineSummary: "火曜 CSS 閾値泳、木曜バイクインターバル、土曜実践ブリック、日曜 10 km 閾値走。",
        triggerSignal: "木曜のバイクインターバルが残業で休みに",
        changeHeadline: "木曜を休養に · 日曜 10 km 閾値走 → イージーラン",
        coachReason:
          "週末に高強度を詰め込みすぎないよう、火曜スイムと土曜の実践ブリックを残し、日曜の閾値走をイージーに落とします。",
        days: [
          { id: "tue", day: "火", discipline: "swim", disciplineLabel: "スイム", title: "CSS 閾値メインセット", role: "維持" },
          {
            id: "thu",
            day: "木",
            discipline: "bike",
            disciplineLabel: "バイク",
            title: "バイク閾値インターバル",
            role: "平日強度",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "休養",
              toTitle: "休養日へ変更",
              toRole: "週末への無理な繰越を回避",
            },
          },
          { id: "sat", day: "土", discipline: "brick", disciplineLabel: "ブリック", title: "オリンピック実践ブリック", role: "最優先で維持" },
          {
            id: "sun",
            day: "日",
            discipline: "run",
            disciplineLabel: "ラン",
            title: "10 km 閾値走",
            role: "高強度ラン",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "イージー",
              toTitle: "イージー有酸素ランへ",
              toRole: "週末の連日高強度を防止",
            },
          },
        ],
      },
    ],
  },
  "swim-training-plan": {
    sharedGoal: "同じ目標：1500 m の巡航ペースを高める",
    changeToggle: "今週プールに行けるのが 2 日だけ",
    profiles: [
      {
        id: "steady",
        label: "普段は週 3 日泳ぐ",
        scheduleScope: "今週の全 3 回（調整後は 2 日入水）",
        baselineSummary: "火曜イージー有酸素、木曜 CSS 閾値メイン、土曜連続持久スイムの週 3 回。",
        triggerSignal: "今週の入水可能日が 3 日 → 2 日に減少",
        changeHeadline: "火曜にドリル統合 · 土曜は見送り · 木曜 CSS を死守",
        coachReason:
          "泳げる火・木の2回に絞り、火曜アップに主要ドリルを組み込み、木曜の CSS 主練を死守。土曜は無理に距離を詰めません。",
        days: [
          {
            id: "tue",
            day: "火",
            discipline: "swim",
            disciplineLabel: "スイム",
            title: "イージー有酸素スイム",
            role: "有酸素リズム",
            changed: {
              toDiscipline: "swim",
              toDisciplineLabel: "スイム",
              toTitle: "技術アップ＋有酸素スイム",
              toRole: "フォームと有酸素を1本に統合",
            },
          },
          { id: "thu", day: "木", discipline: "swim", disciplineLabel: "スイム", title: "CSS 閾値メインセット", role: "最優先で維持" },
          {
            id: "sat",
            day: "土",
            discipline: "swim",
            disciplineLabel: "スイム",
            title: "連続持久スイム",
            role: "長めの連続泳",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "陸トレ/休養",
              toTitle: "入水見送り・肩周りストレッチ",
              toRole: "距離の無理な詰め込みを回避",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "普段は週 4 日泳ぐ",
        scheduleScope: "今週の全 4 回（調整後は 2 日入水）",
        baselineSummary: "月曜ドリル・キック、水曜連続ペース泳、金曜 CSS メイン、日曜ロング泳の週 4 回。",
        triggerSignal: "今週の入水可能日が 4 日 → 2 日に減少",
        changeHeadline: "月曜見送り・日曜繰越 · 水曜ペース泳と金曜 CSS を維持",
        coachReason:
          "水・金の2回に集約するため、月曜ドリルと日曜ロングを外し、連続ペース泳と金曜の CSS 主練の2本をしっかり残します。",
        days: [
          {
            id: "mon",
            day: "月",
            discipline: "swim",
            disciplineLabel: "スイム",
            title: "ドリル・キック練習",
            role: "フォーム調整",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "休養",
              toTitle: "入水見送り",
              toRole: "主要2本に枠を集中",
            },
          },
          { id: "wed", day: "水", discipline: "swim", disciplineLabel: "スイム", title: "連続ペーススイム", role: "維持" },
          { id: "fri", day: "金", discipline: "swim", disciplineLabel: "スイム", title: "CSS 閾値メインセット", role: "最優先で維持" },
          {
            id: "sun",
            day: "日",
            discipline: "swim",
            disciplineLabel: "スイム",
            title: "オープンウォーター／ロング泳",
            role: "持久力強化",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "次週繰越",
              toTitle: "次週へ繰り越し・回復優先",
              toRole: "泳げる週に再開",
            },
          },
        ],
      },
    ],
  },
};

const SPORT_CONTENT_KO: Record<EndurancePlanHubSlug, SportDemoContent> = {
  "cycling-training-plan": {
    sharedGoal: "같은 목표: 100 km 사이클 대회 준비",
    changeToggle: "수요일에 예정에 없던 고강도 그룹 라이딩 추가",
    profiles: [
      {
        id: "steady",
        label: "주 3일 탈 수 있음",
        scheduleScope: "이번 주 전체 3회 일정",
        baselineSummary: "화요일 유산소 베이스, 목요일 FTP 역치, 토요일 장거리 지구력 라이딩.",
        triggerSignal: "수요일 고강도 그룹 라이딩 추가",
        changeHeadline: "목요일: FTP 역치 → 가벼운 회복 라이딩",
        coachReason:
          "수요일에 강한 라이딩을 추가해 연달아 고강도가 겹칩니다. 목요일 역치를 회복 라이딩으로 낮춰 토요일 장거리를 지킵니다.",
        days: [
          { id: "tue", day: "화", discipline: "bike", disciplineLabel: "사이클", title: "유산소 베이스 라이딩", role: "기초 지구력" },
          {
            id: "thu",
            day: "목",
            discipline: "bike",
            disciplineLabel: "사이클",
            title: "FTP 역치 인터벌",
            role: "핵심 강도",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "회복",
              toTitle: "가벼운 회복 라이딩",
              toRole: "토요일 장거리 보호",
            },
          },
          { id: "sat", day: "토", discipline: "bike", disciplineLabel: "사이클", title: "장거리 지구력 라이딩", role: "핵심 보호" },
        ],
      },
      {
        id: "ambitious",
        label: "주 5일 탈 수 있음",
        scheduleScope: "이번 주 전체 5회 일정",
        baselineSummary: "화요일 역치, 수요일 유산소, 목요일 업힐 템포, 토요일 100 km 장거리, 일요일 회복 라이딩.",
        triggerSignal: "수요일 유산소가 고강도 그룹 라이딩으로 변경됨",
        changeHeadline: "목요일: 업힐 템포 → 저강도 유산소",
        coachReason:
          "화·수 이틀 연속 강한 부하가 쌓였으므로 목요일 업힐 템포를 저강도 유산소로 낮춰 사흘 연속 과부하를 막고 토요일 100 km를 지킵니다.",
        days: [
          { id: "tue", day: "화", discipline: "bike", disciplineLabel: "사이클", title: "FTP 역치 인터벌", role: "역치 유지" },
          { id: "wed", day: "수", discipline: "bike", disciplineLabel: "사이클", title: "가벼운 유산소", role: "기초 지구력", roleWhenChanged: "실제는 고강도 그룹 라이딩" },
          {
            id: "thu",
            day: "목",
            discipline: "bike",
            disciplineLabel: "사이클",
            title: "업힐 템포 라이딩",
            role: "템포 자극",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "유산소",
              toTitle: "저강도 유산소 라이딩",
              toRole: "사흘 연속 고강도 방지",
            },
          },
          { id: "sat", day: "토", discipline: "bike", disciplineLabel: "사이클", title: "100 km 장거리 라이딩", role: "핵심 보호" },
          { id: "sun", day: "일", discipline: "recovery", disciplineLabel: "회복", title: "가벼운 회복 라이딩", role: "다리 풀기" },
        ],
      },
    ],
  },
  "ironman-70-3-training-plan": {
    sharedGoal: "같은 목표: IRONMAN 70.3 완주",
    changeToggle: "토요일 90 km 장거리 라이딩이 예상보다 힘들었음",
    profiles: [
      {
        id: "steady",
        label: "주 6회 (첫 70.3)",
        scheduleScope: "이번 주 핵심 4세션",
        baselineSummary: "수요일 수영·목요일 실내 사이클, 주말 장거리 사이클과 지구력 런 균형 배분.",
        triggerSignal: "토요일 90 km 사이클 소모가 예상보다 큼",
        changeHeadline: "일요일: 장거리 런 → 짧은 가벼운 유산소 런",
        coachReason:
          "세 종목은 같은 회복 여유를 공유합니다. 일요일 장거리 런을 짧고 가볍게 낮춰 수요일 수영과 목요일 사이클 흐름을 지킵니다.",
        days: [
          { id: "wed", day: "수", discipline: "swim", disciplineLabel: "수영", title: "연속 유산소 수영", role: "1.9 km 리듬" },
          { id: "thu", day: "목", discipline: "bike", disciplineLabel: "사이클", title: "안정적 실내 사이클", role: "일정한 평일 부하" },
          { id: "sat", day: "토", discipline: "bike", disciplineLabel: "사이클", title: "70.3 장거리 사이클", role: "핵심 사이클", roleWhenChanged: "예상보다 높은 소모" },
          {
            id: "sun",
            day: "일",
            discipline: "run",
            disciplineLabel: "러닝",
            title: "장거리 지구력 런",
            role: "하프마라톤 지구력",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "이지 런",
              toTitle: "짧은 가벼운 유산소 런",
              toRole: "피로한 하체 충격 완화",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "주 8회 (철인 경험자)",
        scheduleScope: "이번 주 핵심 4세션",
        baselineSummary: "화요일 오픈워터 리듬 수영, 목요일 스위트스팟, 토요일 보급 점검 장거리, 일요일 레이스 페이스 브릭 런.",
        triggerSignal: "토요일 빠른 장거리로 피로 상승",
        changeHeadline: "일요일: 가속 포함 브릭 런 → 순수 이지 런",
        coachReason:
          "토요일 장거리로 이미 충분한 자극을 얻었으므로 일요일 가속 구간을 빼고 순수 이지 런으로 다음 주 핵심 훈련을 보호합니다.",
        days: [
          { id: "tue", day: "화", discipline: "swim", disciplineLabel: "수영", title: "오픈워터 리듬 수영", role: "순항 페이스" },
          { id: "thu", day: "목", discipline: "bike", disciplineLabel: "사이클", title: "70.3 스위트스팟", role: "에어로 지속" },
          { id: "sat", day: "토", discipline: "bike", disciplineLabel: "사이클", title: "장거리 + 보급 점검", role: "대회 시뮬레이션", roleWhenChanged: "예상보다 높은 강도" },
          {
            id: "sun",
            day: "일",
            discipline: "brick",
            disciplineLabel: "브릭 런",
            title: "레이스 페이스 포함 장거리 런",
            role: "피로 누적 페이스",
            changed: {
              toDiscipline: "run",
              toDisciplineLabel: "이지 런",
              toTitle: "순수 이지 유산소 런 (가속 제외)",
              toRole: "하체 회복 우선",
            },
          },
        ],
      },
    ],
  },
  "olympic-triathlon-training-plan": {
    sharedGoal: "같은 목표: 올림픽 거리 철인3종 완주",
    changeToggle: "목요일 야근으로 훈련 시간이 없음",
    profiles: [
      {
        id: "steady",
        label: "주 5일 (평일 바쁨)",
        scheduleScope: "이번 주 핵심 4세션",
        baselineSummary: "화요일 기술+CSS 수영, 목요일 40 km 템포 사이클, 토요일 지구력 사이클, 일요일 회복 수영.",
        triggerSignal: "목요일 야근으로 훈련 불가",
        changeHeadline: "목요일 휴식 · 토요일 사이클 → 컴팩트 바이크-런 브릭",
        coachReason:
          "목요일 훈련을 밤늦게 억지로 채우지 않고, 토요일을 컴팩트한 바이크-런 전환 훈련으로 통합해 화·일 수영을 그대로 지킵니다.",
        days: [
          { id: "tue", day: "화", discipline: "swim", disciplineLabel: "수영", title: "기술 + CSS 리듬 수영", role: "핵심 보호" },
          {
            id: "thu",
            day: "목",
            discipline: "bike",
            disciplineLabel: "사이클",
            title: "40 km 템포 사이클",
            role: "평일 핵심 라이딩",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "휴식",
              toTitle: "휴식일로 조정",
              toRole: "일정에 맞춰 무리하지 않기",
            },
          },
          {
            id: "sat",
            day: "토",
            discipline: "bike",
            disciplineLabel: "사이클",
            title: "지구력 사이클",
            role: "단독 라이딩",
            changed: {
              toDiscipline: "brick",
              toDisciplineLabel: "브릭",
              toTitle: "컴팩트 바이크 → 런 브릭",
              toRole: "40 km → 10 km 전환 감각 유지",
            },
          },
          { id: "sun", day: "일", discipline: "swim", disciplineLabel: "수영", title: "가벼운 회복 수영", role: "저충격 회복" },
        ],
      },
      {
        id: "ambitious",
        label: "주 6일 (10 km 스피드)",
        scheduleScope: "이번 주 핵심 4세션",
        baselineSummary: "화요일 CSS 역치 수영, 목요일 사이클 인터벌, 토요일 실전 브릭, 일요일 10 km 역치 런.",
        triggerSignal: "목요일 사이클 인터벌 야근으로 결근",
        changeHeadline: "목요일 휴식 · 일요일 10 km 역치 런 → 가벼운 유산소 런",
        coachReason:
          "주말에 고강도를 몰아넣지 않도록 화요일 수영과 토요일 올림픽 브릭은 유지하고, 일요일 10 km 역치 런을 가벼운 런으로 낮춥니다.",
        days: [
          { id: "tue", day: "화", discipline: "swim", disciplineLabel: "수영", title: "CSS 역치 메인 세트", role: "핵심 보호" },
          {
            id: "thu",
            day: "목",
            discipline: "bike",
            disciplineLabel: "사이클",
            title: "사이클 역치 인터벌",
            role: "주중 강도",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "휴식",
              toTitle: "휴식일로 조정",
              toRole: "주말 과밀 방지",
            },
          },
          { id: "sat", day: "토", discipline: "brick", disciplineLabel: "브릭", title: "올림픽 바이크-런 브릭", role: "핵심 보호" },
          {
            id: "sun",
            day: "일",
            discipline: "run",
            disciplineLabel: "러닝",
            title: "10 km 역치 런",
            role: "고강도 런",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "이지 런",
              toTitle: "가벼운 유산소 런",
              toRole: "주말 연속 고강도 방지",
            },
          },
        ],
      },
    ],
  },
  "swim-training-plan": {
    sharedGoal: "같은 목표: 1500 m 지속 페이스 향상",
    changeToggle: "이번 주 입수 가능일이 2일뿐",
    profiles: [
      {
        id: "steady",
        label: "평소 주 3일 수영",
        scheduleScope: "이번 주 전체 3회 (조정 후 2일 입수)",
        baselineSummary: "화요일 가벼운 유산소, 목요일 CSS 역치 메인, 토요일 연속 지구력 수영 총 3회.",
        triggerSignal: "이번 주 입수 가능일이 3일 → 2일로 감소",
        changeHeadline: "화요일에 기술 통합 · 토요일 입수 생략 · 목요일 CSS 보호",
        coachReason:
          "화·목 두 번만 입수할 수 있으므로 화요일 워밍업에 핵심 드릴을 합치고 목요일 CSS 메인을 지키며, 토요일은 억지로 거리를 채우지 않습니다.",
        days: [
          {
            id: "tue",
            day: "화",
            discipline: "swim",
            disciplineLabel: "수영",
            title: "가벼운 유산소 수영",
            role: "안정적 리듬",
            changed: {
              toDiscipline: "swim",
              toDisciplineLabel: "수영",
              toTitle: "기술 워밍업 + 유산소 수영",
              toRole: "자세와 유산소 한 번에 챙기기",
            },
          },
          { id: "thu", day: "목", discipline: "swim", disciplineLabel: "수영", title: "CSS 역치 메인 세트", role: "핵심 보호" },
          {
            id: "sat",
            day: "토",
            discipline: "swim",
            disciplineLabel: "수영",
            title: "연속 지구력 수영",
            role: "지속 스트로크",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "지상/휴식",
              toTitle: "입수 생략 · 짧은 어깨 스트레칭",
              toRole: "무리한 거리 보충 방지",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "평소 주 4일 수영",
        scheduleScope: "이번 주 전체 4회 (조정 후 2일 입수)",
        baselineSummary: "월요일 드릴·킥, 수요일 연속 페이스 수영, 금요일 CSS 메인, 일요일 장거리 총 4회.",
        triggerSignal: "이번 주 입수 가능일이 4일 → 2일로 감소",
        changeHeadline: "월요일 생략·일요일 이월 · 수요일 페이스와 금요일 CSS 유지",
        coachReason:
          "수·금 두 번만 입수 가능하므로 월요일 드릴과 일요일 장거리를 빼고 연속 페이스 수영과 금요일 CSS 핵심 세트를 그대로 남깁니다.",
        days: [
          {
            id: "mon",
            day: "월",
            discipline: "swim",
            disciplineLabel: "수영",
            title: "드릴 및 킥 연습",
            role: "영법 보완",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "휴식",
              toTitle: "입수 생략",
              toRole: "핵심 2회에 집중",
            },
          },
          { id: "wed", day: "수", discipline: "swim", disciplineLabel: "수영", title: "연속 페이스 수영", role: "핵심 보호" },
          { id: "fri", day: "금", discipline: "swim", disciplineLabel: "수영", title: "CSS 역치 메인 세트", role: "핵심 보호" },
          {
            id: "sun",
            day: "일",
            discipline: "swim",
            disciplineLabel: "수영",
            title: "오픈워터 / 장거리 수영",
            role: "지구력 확장",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "이월",
              toTitle: "다음 주로 이월 · 회복 유지",
              toRole: "입수 회복 시 이어서 진행",
            },
          },
        ],
      },
    ],
  },
};

const SPORT_CONTENT_DE: Record<EndurancePlanHubSlug, SportDemoContent> = {
  "cycling-training-plan": {
    sharedGoal: "Gleiches Ziel: Fit für eine 100-km-Ausfahrt",
    changeToggle: "Ungeplante harte Gruppenausfahrt am Mittwoch",
    profiles: [
      {
        id: "steady",
        label: "3 Radtage/Woche",
        scheduleScope: "Komplette 3-Fahrten-Woche",
        baselineSummary: "Dienstag Grundlage, Donnerstag FTP-Schwelle und Samstag lange Ausdauerfahrt.",
        triggerSignal: "Zusätzliche harte Ausfahrt am Mittwoch",
        changeHeadline: "Do: FTP-Schwelle → Lockeres Ausrollen",
        coachReason:
          "Nach der harten Mittwochsrunde wird die Donnerstagsschwelle zu lockerem Rollen, damit deine lange Samstagsfahrt stark bleibt.",
        days: [
          { id: "tue", day: "Di", discipline: "bike", disciplineLabel: "Rad", title: "Aerobe Grundlagenfahrt", role: "Basis aufbauen" },
          {
            id: "thu",
            day: "Do",
            discipline: "bike",
            disciplineLabel: "Rad",
            title: "FTP-Schwellenintervalle",
            role: "Schlüsseleinheit",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Erholung",
              toTitle: "Lockeres regeneratives Rollen",
              toRole: "Samstagsfahrt schützen",
            },
          },
          { id: "sat", day: "Sa", discipline: "bike", disciplineLabel: "Rad", title: "Lange Ausdauerfahrt", role: "Geschützt" },
        ],
      },
      {
        id: "ambitious",
        label: "5 Radtage/Woche",
        scheduleScope: "Komplette 5-Fahrten-Woche",
        baselineSummary: "Dienstag Schwelle, Mittwoch Grundlage, Donnerstag Bergtempo, Samstag 100-km-Langfahrt, Sonntag locker.",
        triggerSignal: "Mittwochs-Grundlage wurde zur harten Gruppenausfahrt",
        changeHeadline: "Do: Bergtempo → Ruhige Grundlagenfahrt",
        coachReason:
          "Nach Dienstag und Mittwoch senkt der Coach Donnerstag auf ruhige Grundlage – keine drei harten Tage in Folge, volle Frische für Samstag 100 km.",
        days: [
          { id: "tue", day: "Di", discipline: "bike", disciplineLabel: "Rad", title: "FTP-Schwellenintervalle", role: "Schwelle halten" },
          { id: "wed", day: "Mi", discipline: "bike", disciplineLabel: "Rad", title: "Lockere Grundlage", role: "Ruhige Basis", roleWhenChanged: "Wurde harte Gruppenrunde" },
          {
            id: "thu",
            day: "Do",
            discipline: "bike",
            disciplineLabel: "Rad",
            title: "Bergtempo-Fahrt",
            role: "Tempoblock",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Grundlage",
              toTitle: "Ruhige aerobe Ausfahrt",
              toRole: "Keine 3 harten Tage in Folge",
            },
          },
          { id: "sat", day: "Sa", discipline: "bike", disciplineLabel: "Rad", title: "100-km-Langfahrt", role: "Geschützt" },
          { id: "sun", day: "So", discipline: "recovery", disciplineLabel: "Erholung", title: "Lockeres Ausfahren", role: "Beine lockern" },
        ],
      },
    ],
  },
  "ironman-70-3-training-plan": {
    sharedGoal: "Gleiches Ziel: IRONMAN 70.3 finishen",
    changeToggle: "Samstags-Langfahrt (90 km) war härter als geplant",
    profiles: [
      {
        id: "steady",
        label: "6 Einheiten/Woche (erster 70.3)",
        scheduleScope: "4 Schlüsseleinheiten dieser Woche",
        baselineSummary: "Ausgewogen über Schwimmen, Rad und Laufen mit langem Wochenende.",
        triggerSignal: "Hohe Radlast am Samstag",
        changeHeadline: "So: Langer Lauf → Verkürzter lockerer Dauerlauf",
        coachReason:
          "Alle drei Sportarten teilen ein Erholungskonto – Sonntag kurz und locker laufen, während Mittwoch-Schwimmen und Donnerstag-Rad bleiben.",
        days: [
          { id: "wed", day: "Mi", discipline: "swim", disciplineLabel: "Schwimmen", title: "Durchgehendes Schwimmen", role: "1,9-km-Rhythmus" },
          { id: "thu", day: "Do", discipline: "bike", disciplineLabel: "Rad", title: "Kontrollierte Indoor-Fahrt", role: "Planbare Last" },
          { id: "sat", day: "Sa", discipline: "bike", disciplineLabel: "Rad", title: "70.3-Langfahrt", role: "Haupt-Radeinheit", roleWhenChanged: "Härter als geplant" },
          {
            id: "sun",
            day: "So",
            discipline: "run",
            disciplineLabel: "Laufen",
            title: "Langer Dauerlauf",
            role: "Halbmarathon-Basis",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Locker",
              toTitle: "Verkürzter lockerer Dauerlauf",
              toRole: "Müde Beine entlasten",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "8 Einheiten/Woche (erfahren)",
        scheduleScope: "4 Schlüsseleinheiten dieser Woche",
        baselineSummary: "Dienstag Rhythmus-Schwimmen, Donnerstag Sweet-Spot, Samstag Verpflegungs-Langfahrt, Sonntag Koppellauf mit Renntempo.",
        triggerSignal: "Schnelle Samstagsfahrt erhöht Gesamtlast",
        changeHeadline: "So: Koppellauf mit Renntempo → Rein lockerer Lauf",
        coachReason:
          "Samstag brachte bereits starken Radreiz – Sonntag ohne Tempoblöcke rein locker laufen, um nächste Woche Dienstag und Donnerstag zu schützen.",
        days: [
          { id: "tue", day: "Di", discipline: "swim", disciplineLabel: "Schwimmen", title: "Freiwasser-Rhythmus", role: "Grundtempo" },
          { id: "thu", day: "Do", discipline: "bike", disciplineLabel: "Rad", title: "70.3-Sweet-Spot", role: "Aero-Haltbarkeit" },
          { id: "sat", day: "Sa", discipline: "bike", disciplineLabel: "Rad", title: "Langfahrt + Verpflegung", role: "Wettkampfprobe", roleWhenChanged: "Höhere Last als geplant" },
          {
            id: "sun",
            day: "So",
            discipline: "brick",
            disciplineLabel: "Koppellauf",
            title: "Langer Lauf mit Renntempo",
            role: "Pacing auf Vorermüdung",
            changed: {
              toDiscipline: "run",
              toDisciplineLabel: "Locker",
              toTitle: "Rein lockerer Lauf (ohne Tempo)",
              toRole: "Erholung sichern",
            },
          },
        ],
      },
    ],
  },
  "olympic-triathlon-training-plan": {
    sharedGoal: "Gleiches Ziel: Olympischen Triathlon finishen",
    changeToggle: "Überstunden am Donnerstag – keine Trainingszeit",
    profiles: [
      {
        id: "steady",
        label: "5 Tage/Woche (volle Arbeitswoche)",
        scheduleScope: "4 Schlüsseleinheiten dieser Woche",
        baselineSummary: "Dienstag Technik/CSS, Donnerstag 40-km-Tempo, Samstag Grundlage, Sonntag Regenerationsschwimmen.",
        triggerSignal: "Donnerstag fällt wegen Überstunden aus",
        changeHeadline: "Do → Ruhetag · Sa Rad → Kompaktes Rad-Lauf-Koppeln",
        coachReason:
          "Statt Donnerstag spät nachzuholen, bündelt Samstag ein kompaktes Koppeltraining; Dienstag- und Sonntagsschwimmen bleiben erhalten.",
        days: [
          { id: "tue", day: "Di", discipline: "swim", disciplineLabel: "Schwimmen", title: "Technik + CSS-Rhythmus", role: "Geschützt" },
          {
            id: "thu",
            day: "Do",
            discipline: "bike",
            disciplineLabel: "Rad",
            title: "40-km-Tempofahrt",
            role: "Werktags-Schlüssel",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Ruhe",
              toTitle: "Als Ruhetag eingeplant",
              toRole: "Kein spätes Nachholen",
            },
          },
          {
            id: "sat",
            day: "Sa",
            discipline: "bike",
            disciplineLabel: "Rad",
            title: "Grundlagenfahrt",
            role: "Einzel-Radfahrt",
            changed: {
              toDiscipline: "brick",
              toDisciplineLabel: "Koppel",
              toTitle: "Kompaktes Rad-Lauf-Koppeln",
              toRole: "Wechsel 40 km → 10 km sichern",
            },
          },
          { id: "sun", day: "So", discipline: "swim", disciplineLabel: "Schwimmen", title: "Lockeres Schwimmen", role: "Sanfte Erholung" },
        ],
      },
      {
        id: "ambitious",
        label: "6 Tage/Woche (schneller 10-km-Lauf)",
        scheduleScope: "4 Schlüsseleinheiten dieser Woche",
        baselineSummary: "Dienstag CSS-Serie, Donnerstag Radintervalle, Samstag Olympia-Koppeln, Sonntag 10-km-Schwellenlauf.",
        triggerSignal: "Donnerstag-Radintervalle fallen aus",
        changeHeadline: "Do → Ruhetag · So 10-km-Schwelle → Lockerer Lauf",
        coachReason:
          "Nicht alle harten Einheiten ins Wochenende pressen – Dienstag und Samstags-Koppeln bleiben, Sonntag wird zum lockeren Lauf.",
        days: [
          { id: "tue", day: "Di", discipline: "swim", disciplineLabel: "Schwimmen", title: "CSS-Schwellenserie", role: "Geschützt" },
          {
            id: "thu",
            day: "Do",
            discipline: "bike",
            disciplineLabel: "Rad",
            title: "Rad-Schwellenintervalle",
            role: "Wochenmitte-Qualität",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Ruhe",
              toTitle: "Als Ruhetag eingeplant",
              toRole: "Wochenende nicht überladen",
            },
          },
          { id: "sat", day: "Sa", discipline: "brick", disciplineLabel: "Koppel", title: "Olympia-Koppeltraining", role: "Geschützte Kerneinheit" },
          {
            id: "sun",
            day: "So",
            discipline: "run",
            disciplineLabel: "Laufen",
            title: "10-km-Schwellenlauf",
            role: "Hohe Laufintensität",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Locker",
              toTitle: "Lockerer Dauerlauf",
              toRole: "Keine zwei Spitzen in Folge",
            },
          },
        ],
      },
    ],
  },
  "swim-training-plan": {
    sharedGoal: "Gleiches Ziel: 1500-m-Dauertempo verbessern",
    changeToggle: "Diese Woche nur 2 Beckentage möglich",
    profiles: [
      {
        id: "steady",
        label: "Normal 3 Schwimmtage/Woche",
        scheduleScope: "Komplette 3-Tage-Woche (2 Beckentage nach Anpassung)",
        baselineSummary: "Dienstag locker aerob, Donnerstag CSS-Hauptserie, Samstag Ausdauerschwimmen.",
        triggerSignal: "Beckentage von 3 auf 2 reduziert",
        changeHeadline: "Di Technik integrieren · Sa streichen · Do CSS schützen",
        coachReason:
          "Mit nur Dienstag und Donnerstag im Becken fließen Technikdrills ins Dienstags-Aufwärmen ein, Donnerstag-CSS bleibt geschützt und Samstag entfällt.",
        days: [
          {
            id: "tue",
            day: "Di",
            discipline: "swim",
            disciplineLabel: "Schwimmen",
            title: "Lockeres Grundlagen-Schwimmen",
            role: "Ruhiger Rhythmus",
            changed: {
              toDiscipline: "swim",
              toDisciplineLabel: "Schwimmen",
              toTitle: "Technik-Aufwärmen + Grundlage",
              toRole: "Technik und Basis bündeln",
            },
          },
          { id: "thu", day: "Do", discipline: "swim", disciplineLabel: "Schwimmen", title: "CSS-Schwellenserie", role: "Geschützt" },
          {
            id: "sat",
            day: "Sa",
            discipline: "swim",
            disciplineLabel: "Schwimmen",
            title: "Ausdauerschwimmen",
            role: "Gleichmäßiger Zug",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Athletik",
              toTitle: "Kein Becken · Kurze Schultermobilität",
              toRole: "Keine erzwungenen Zusatzmeter",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "Normal 4 Schwimmtage/Woche",
        scheduleScope: "Komplette 4-Tage-Woche (2 Beckentage nach Anpassung)",
        baselineSummary: "Montag Technik/Beine, Mittwoch Dauertempo, Freitag CSS-Hauptserie, Sonntag Langstrecke.",
        triggerSignal: "Beckentage von 4 auf 2 reduziert",
        changeHeadline: "Mo streichen & So schieben · Mi Tempo & Fr CSS behalten",
        coachReason:
          "Bei nur zwei Terminen bleiben Mittwoch-Dauertempo und Freitag-CSS vollständig erhalten; Montag und Sonntag werden gestrichen bzw. verschoben.",
        days: [
          {
            id: "mon",
            day: "Mo",
            discipline: "swim",
            disciplineLabel: "Schwimmen",
            title: "Technik und Beinschlag",
            role: "Feinschliff",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Ruhe",
              toTitle: "Kein Becken",
              toRole: "Fokus auf Kerneinheiten",
            },
          },
          { id: "wed", day: "Mi", discipline: "swim", disciplineLabel: "Schwimmen", title: "Konstantes Dauertempo", role: "Geschützt" },
          { id: "fri", day: "Fr", discipline: "swim", disciplineLabel: "Schwimmen", title: "CSS-Schwellenserie", role: "Geschützt" },
          {
            id: "sun",
            day: "So",
            discipline: "swim",
            disciplineLabel: "Schwimmen",
            title: "Freiwasser / Langstrecke",
            role: "Ausdauer",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Verschoben",
              toTitle: "Auf nächste Woche verschoben",
              toRole: "Frisch bleiben",
            },
          },
        ],
      },
    ],
  },
};

const SPORT_CONTENT_FR: Record<EndurancePlanHubSlug, SportDemoContent> = {
  "cycling-training-plan": {
    sharedGoal: "Même objectif : préparer une sortie de 100 km",
    changeToggle: "Sortie de groupe intense imprévue mercredi",
    profiles: [
      {
        id: "steady",
        label: "3 jours vélo/sem.",
        scheduleScope: "Semaine complète (3 sorties)",
        baselineSummary: "Mardi endurance, jeudi seuil FTP et samedi sortie longue.",
        triggerSignal: "Sortie intense ajoutée mercredi",
        changeHeadline: "Jeu : Seuil FTP → Sortie souple de récupération",
        coachReason:
          "Après l’effort imprévu de mercredi, passer le jeudi en récupération protège votre sortie longue de samedi.",
        days: [
          { id: "tue", day: "Mar", discipline: "bike", disciplineLabel: "Vélo", title: "Endurance aérobie", role: "Base aérobie" },
          {
            id: "thu",
            day: "Jeu",
            discipline: "bike",
            disciplineLabel: "Vélo",
            title: "Intervalles seuil FTP",
            role: "Séance clé",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Récup.",
              toTitle: "Sortie souple de récupération",
              toRole: "Protéger la sortie de samedi",
            },
          },
          { id: "sat", day: "Sam", discipline: "bike", disciplineLabel: "Vélo", title: "Sortie longue d’endurance", role: "Protégée" },
        ],
      },
      {
        id: "ambitious",
        label: "5 jours vélo/sem.",
        scheduleScope: "Semaine complète (5 sorties)",
        baselineSummary: "Mardi seuil, mercredi endurance, jeudi tempo en côte, samedi 100 km, dimanche récup.",
        triggerSignal: "Mercredi endurance devenu sortie intense",
        changeHeadline: "Jeu : Tempo en côte → Endurance douce",
        coachReason:
          "Avec mardi et mercredi intenses, alléger jeudi évite trois jours durs d’affilée et préserve votre 100 km du samedi.",
        days: [
          { id: "tue", day: "Mar", discipline: "bike", disciplineLabel: "Vélo", title: "Intervalles seuil FTP", role: "Seuil" },
          { id: "wed", day: "Mer", discipline: "bike", disciplineLabel: "Vélo", title: "Endurance facile", role: "Base aérobie", roleWhenChanged: "Devenue sortie intense" },
          {
            id: "thu",
            day: "Jeu",
            discipline: "bike",
            disciplineLabel: "Vélo",
            title: "Tempo en côte",
            role: "Bloc tempo",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Endurance",
              toTitle: "Endurance basse intensité",
              toRole: "Éviter 3 jours durs de suite",
            },
          },
          { id: "sat", day: "Sam", discipline: "bike", disciplineLabel: "Vélo", title: "Sortie longue 100 km", role: "Protégée" },
          { id: "sun", day: "Dim", discipline: "recovery", disciplineLabel: "Récup.", title: "Sortie souple", role: "Décrassage" },
        ],
      },
    ],
  },
  "ironman-70-3-training-plan": {
    sharedGoal: "Même objectif : finir l’IRONMAN 70.3",
    changeToggle: "La sortie longue 90 km de samedi a coûté plus d’énergie",
    profiles: [
      {
        id: "steady",
        label: "6 séances/sem. (1er 70.3)",
        scheduleScope: "4 séances clés cette semaine",
        baselineSummary: "Natation mercredi, vélo jeudi, sortie longue samedi et course longue dimanche.",
        triggerSignal: "Sortie vélo 90 km plus exigeante que prévu",
        changeHeadline: "Dim : Sortie longue → Footing facile raccourci",
        coachReason:
          "Les trois sports partagent la même récupération : raccourcir dimanche en footing facile protège vos jambes tout en gardant mercredi et jeudi intacts.",
        days: [
          { id: "wed", day: "Mer", discipline: "swim", disciplineLabel: "Natation", title: "Natation continue", role: "Rythme 1,9 km" },
          { id: "thu", day: "Jeu", discipline: "bike", disciplineLabel: "Vélo", title: "Vélo contrôlé", role: "Charge maîtrisée" },
          { id: "sat", day: "Sam", discipline: "bike", disciplineLabel: "Vélo", title: "Sortie longue 70.3", role: "Séance vélo clé", roleWhenChanged: "Plus exigeante que prévu" },
          {
            id: "sun",
            day: "Dim",
            discipline: "run",
            disciplineLabel: "Course",
            title: "Sortie longue",
            role: "Base semi-marathon",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Footing",
              toTitle: "Footing facile raccourci",
              toRole: "Limiter les chocs",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "8 séances/sem. (confirmé)",
        scheduleScope: "4 séances clés cette semaine",
        baselineSummary: "Mardi eau libre, jeudi sweet-spot, samedi nutrition, dimanche enchaînement allure course.",
        triggerSignal: "Samedi rapide, fatigue combinée en hausse",
        changeHeadline: "Dim : Enchaînement allure course → Footing pur facile",
        coachReason:
          "Samedi a déjà fourni le stimulus clé : supprimer les relances dimanche préserve mardi et jeudi de la semaine suivante.",
        days: [
          { id: "tue", day: "Mar", discipline: "swim", disciplineLabel: "Natation", title: "Rythme eau libre", role: "Allure croisière" },
          { id: "thu", day: "Jeu", discipline: "bike", disciplineLabel: "Vélo", title: "Sweet-spot 70.3", role: "Tenue aéro" },
          { id: "sat", day: "Sam", discipline: "bike", disciplineLabel: "Vélo", title: "Long + test nutrition", role: "Simulation d’épreuve", roleWhenChanged: "Charge plus élevée" },
          {
            id: "sun",
            day: "Dim",
            discipline: "brick",
            disciplineLabel: "Brick",
            title: "Long avec blocs allure course",
            role: "Allure sous fatigue",
            changed: {
              toDiscipline: "run",
              toDisciplineLabel: "Footing",
              toTitle: "Footing facile (sans relances)",
              toRole: "Préserver les jambes",
            },
          },
        ],
      },
    ],
  },
  "olympic-triathlon-training-plan": {
    sharedGoal: "Même objectif : finir un triathlon olympique",
    changeToggle: "Heures sup jeudi : pas le temps de s’entraîner",
    profiles: [
      {
        id: "steady",
        label: "5 jours/sem. (semaine dense)",
        scheduleScope: "4 séances clés cette semaine",
        baselineSummary: "Mardi technique/CSS, jeudi tempo 40 km, samedi endurance vélo, dimanche récup natation.",
        triggerSignal: "Séance de jeudi annulée par le travail",
        changeHeadline: "Jeu → Repos · Sam vélo → Enchaînement compact vélo-course",
        coachReason:
          "Sans forcer jeudi soir, samedi devient un enchaînement compact vélo-course tout en conservant mardi et dimanche en natation.",
        days: [
          { id: "tue", day: "Mar", discipline: "swim", disciplineLabel: "Natation", title: "Technique + CSS", role: "Protégée" },
          {
            id: "thu",
            day: "Jeu",
            discipline: "bike",
            disciplineLabel: "Vélo",
            title: "Tempo vélo 40 km",
            role: "Séance clé semaine",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Repos",
              toTitle: "Passé en repos",
              toRole: "Respecter l’agenda",
            },
          },
          {
            id: "sat",
            day: "Sam",
            discipline: "bike",
            disciplineLabel: "Vélo",
            title: "Endurance vélo",
            role: "Vélo seul",
            changed: {
              toDiscipline: "brick",
              toDisciplineLabel: "Brick",
              toTitle: "Enchaînement vélo → course compact",
              toRole: "Travailler 40 km → 10 km",
            },
          },
          { id: "sun", day: "Dim", discipline: "swim", disciplineLabel: "Natation", title: "Natation douce", role: "Récupération" },
        ],
      },
      {
        id: "ambitious",
        label: "6 jours/sem. (vitesse 10 km)",
        scheduleScope: "4 séances clés cette semaine",
        baselineSummary: "Mardi seuil CSS, jeudi intervalles vélo, samedi brick olympique, dimanche seuil 10 km.",
        triggerSignal: "Intervalles vélo de jeudi annulés",
        changeHeadline: "Jeu → Repos · Dim seuil 10 km → Footing facile",
        coachReason:
          "Éviter d’empiler deux gros jours ce week-end : garder mardi et l’enchaînement samedi, et alléger le 10 km de dimanche.",
        days: [
          { id: "tue", day: "Mar", discipline: "swim", disciplineLabel: "Natation", title: "Série seuil CSS", role: "Protégée" },
          {
            id: "thu",
            day: "Jeu",
            discipline: "bike",
            disciplineLabel: "Vélo",
            title: "Intervalles seuil vélo",
            role: "Intensité semaine",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Repos",
              toTitle: "Passé en repos",
              toRole: "Ne pas surcharger le week-end",
            },
          },
          { id: "sat", day: "Sam", discipline: "brick", disciplineLabel: "Brick", title: "Enchaînement olympique", role: "Séance clé protégée" },
          {
            id: "sun",
            day: "Dim",
            discipline: "run",
            disciplineLabel: "Course",
            title: "Seuil 10 km",
            role: "Haute intensité",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Footing",
              toTitle: "Footing aérobie facile",
              toRole: "Éviter la surcharge",
            },
          },
        ],
      },
    ],
  },
  "swim-training-plan": {
    sharedGoal: "Même objectif : améliorer l’allure sur 1500 m",
    changeToggle: "Seulement 2 jours de piscine cette semaine",
    profiles: [
      {
        id: "steady",
        label: "Habituellement 3 jours/sem.",
        scheduleScope: "Semaine complète de 3 séances (2 bassins après ajustement)",
        baselineSummary: "Mardi aérobie facile, jeudi série CSS, samedi endurance continue.",
        triggerSignal: "Accès bassin réduit de 3 à 2 jours",
        changeHeadline: "Éducatifs intégrés mardi · Samedi annulé · Jeudi CSS gardé",
        coachReason:
          "Avec seulement mardi et jeudi en bassin, intégrer les éducatifs mardi, protéger la série CSS jeudi et supprimer samedi sans forcer le volume.",
        days: [
          {
            id: "tue",
            day: "Mar",
            discipline: "swim",
            disciplineLabel: "Natation",
            title: "Aérobie facile",
            role: "Rythme régulier",
            changed: {
              toDiscipline: "swim",
              toDisciplineLabel: "Natation",
              toTitle: "Éducatifs + aérobie continu",
              toRole: "Geste et base réunis",
            },
          },
          { id: "thu", day: "Jeu", discipline: "swim", disciplineLabel: "Natation", title: "Série seuil CSS", role: "Protégée" },
          {
            id: "sat",
            day: "Sam",
            discipline: "swim",
            disciplineLabel: "Natation",
            title: "Endurance continue",
            role: "Allonge",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "À sec",
              toTitle: "Pas de bassin · Mobilité épaules",
              toRole: "Sans surcharger les autres séances",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "Habituellement 4 jours/sem.",
        scheduleScope: "Semaine complète de 4 séances (2 bassins après ajustement)",
        baselineSummary: "Lundi éducatifs/jambes, mercredi allure continue, vendredi série CSS, dimanche long.",
        triggerSignal: "Accès bassin réduit de 4 à 2 jours",
        changeHeadline: "Lundi annulé & dimanche reporté · Mercredi et vendredi gardés",
        coachReason:
          "Avec deux créneaux seulement, conserver mercredi allure continue et vendredi seuil CSS, en retirant lundi et en reportant dimanche.",
        days: [
          {
            id: "mon",
            day: "Lun",
            discipline: "swim",
            disciplineLabel: "Natation",
            title: "Éducatifs et battements",
            role: "Technique",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Repos",
              toTitle: "Pas de bassin",
              toRole: "Garder les 2 séances clés",
            },
          },
          { id: "wed", day: "Mer", discipline: "swim", disciplineLabel: "Natation", title: "Nage allure continue", role: "Protégée" },
          { id: "fri", day: "Ven", discipline: "swim", disciplineLabel: "Natation", title: "Série seuil CSS", role: "Protégée" },
          {
            id: "sun",
            day: "Dim",
            discipline: "swim",
            disciplineLabel: "Natation",
            title: "Eau libre / long",
            role: "Endurance",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Reporté",
              toTitle: "Reporté à la semaine prochaine",
              toRole: "Rester frais",
            },
          },
        ],
      },
    ],
  },
};

const SPORT_CONTENT_ES: Record<EndurancePlanHubSlug, SportDemoContent> = {
  "cycling-training-plan": {
    sharedGoal: "Misma meta: preparar una ruta de 100 km",
    changeToggle: "Salida grupal intensa imprevista el miércoles",
    profiles: [
      {
        id: "steady",
        label: "Puedo salir 3 días/sem.",
        scheduleScope: "Semana completa de 3 salidas",
        baselineSummary: "Martes base aeróbica, jueves umbral FTP y sábado tirada larga.",
        triggerSignal: "Salida grupal dura añadida el miércoles",
        changeHeadline: "Jue: Umbral FTP → Rodaje suave de recuperación",
        coachReason:
          "Al añadir una salida fuerte el miércoles, cambiar el umbral del jueves por rodaje suave protege tu tirada larga del sábado.",
        days: [
          { id: "tue", day: "Mar", discipline: "bike", disciplineLabel: "Bici", title: "Rodaje aeróbico", role: "Base aeróbica" },
          {
            id: "thu",
            day: "Jue",
            discipline: "bike",
            disciplineLabel: "Bici",
            title: "Intervalos umbral FTP",
            role: "Sesión clave",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Recup.",
              toTitle: "Rodaje suave de recuperación",
              toRole: "Proteger la tirada del sábado",
            },
          },
          { id: "sat", day: "Sáb", discipline: "bike", disciplineLabel: "Bici", title: "Tirada larga", role: "Protegida" },
        ],
      },
      {
        id: "ambitious",
        label: "Puedo salir 5 días/sem.",
        scheduleScope: "Semana completa de 5 salidas",
        baselineSummary: "Martes umbral, miércoles aeróbico, jueves tempo en subida, sábado 100 km y domingo suave.",
        triggerSignal: "El aeróbico del miércoles fue una salida grupal dura",
        changeHeadline: "Jue: Tempo en subida → Aeróbico de baja intensidad",
        coachReason:
          "Tras martes y miércoles exigentes, bajar el jueves a rodaje suave evita tres días duros seguidos y cuida el fondo de 100 km del sábado.",
        days: [
          { id: "tue", day: "Mar", discipline: "bike", disciplineLabel: "Bici", title: "Intervalos umbral FTP", role: "Umbral" },
          { id: "wed", day: "Mié", discipline: "bike", disciplineLabel: "Bici", title: "Aeróbico suave", role: "Base aeróbica", roleWhenChanged: "Fue salida grupal dura" },
          {
            id: "thu",
            day: "Jue",
            discipline: "bike",
            disciplineLabel: "Bici",
            title: "Tempo en subida",
            role: "Bloque tempo",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Aeróbico",
              toTitle: "Rodaje aeróbico suave",
              toRole: "Evitar 3 días duros seguidos",
            },
          },
          { id: "sat", day: "Sáb", discipline: "bike", disciplineLabel: "Bici", title: "Fondo 100 km", role: "Protegida" },
          { id: "sun", day: "Dom", discipline: "recovery", disciplineLabel: "Recup.", title: "Soltura suave", role: "Recuperar piernas" },
        ],
      },
    ],
  },
  "ironman-70-3-training-plan": {
    sharedGoal: "Misma meta: completar un IRONMAN 70.3",
    changeToggle: "La bici de 90 km del sábado cansó más de lo previsto",
    profiles: [
      {
        id: "steady",
        label: "6 sesiones/sem. (primer 70.3)",
        scheduleScope: "4 sesiones clave esta semana",
        baselineSummary: "Natación miércoles, bici jueves, fondo largo sábado y tirada larga domingo.",
        triggerSignal: "Bici de 90 km más exigente de lo previsto",
        changeHeadline: "Dom: Tirada larga → Carrera aeróbica suave y corta",
        coachReason:
          "Los tres deportes comparten recuperación: acortar el domingo a carrera suave protege tus piernas sin tocar miércoles ni jueves.",
        days: [
          { id: "wed", day: "Mié", discipline: "swim", disciplineLabel: "Natación", title: "Nado continuo", role: "Ritmo 1,9 km" },
          { id: "thu", day: "Jue", discipline: "bike", disciplineLabel: "Bici", title: "Bici controlada", role: "Carga estable" },
          { id: "sat", day: "Sáb", discipline: "bike", disciplineLabel: "Bici", title: "Bici larga 70.3", role: "Sesión clave bici", roleWhenChanged: "Más dura de lo previsto" },
          {
            id: "sun",
            day: "Dom",
            discipline: "run",
            disciplineLabel: "Carrera",
            title: "Tirada larga",
            role: "Resistencia media maratón",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Suave",
              toTitle: "Carrera aeróbica suave y corta",
              toRole: "Reducir impacto",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "8 sesiones/sem. (con experiencia)",
        scheduleScope: "4 sesiones clave esta semana",
        baselineSummary: "Martes aguas abiertas, jueves sweet-spot, sábado nutrición, domingo brick con ritmo de carrera.",
        triggerSignal: "Sábado rápido eleva la fatiga combinada",
        changeHeadline: "Dom: Brick con cambios de ritmo → Rodaje suave puro",
        coachReason:
          "El sábado ya dio gran estímulo: quitar los tramos rápidos del domingo protege el martes y jueves de la próxima semana.",
        days: [
          { id: "tue", day: "Mar", discipline: "swim", disciplineLabel: "Natación", title: "Ritmo aguas abiertas", role: "Crucero" },
          { id: "thu", day: "Jue", discipline: "bike", disciplineLabel: "Bici", title: "Sweet-spot 70.3", role: "Estabilidad aero" },
          { id: "sat", day: "Sáb", discipline: "bike", disciplineLabel: "Bici", title: "Fondo + nutrición", role: "Simulación real", roleWhenChanged: "Carga mayor a la prevista" },
          {
            id: "sun",
            day: "Dom",
            discipline: "brick",
            disciplineLabel: "Brick",
            title: "Tirada con bloques de ritmo",
            role: "Ritmo bajo fatiga",
            changed: {
              toDiscipline: "run",
              toDisciplineLabel: "Suave",
              toTitle: "Rodaje suave (sin aceleraciones)",
              toRole: "Proteger recuperación",
            },
          },
        ],
      },
    ],
  },
  "olympic-triathlon-training-plan": {
    sharedGoal: "Misma meta: terminar un triatlón olímpico",
    changeToggle: "Horas extra el jueves: sin tiempo para entrenar",
    profiles: [
      {
        id: "steady",
        label: "5 días/sem. (semana ocupada)",
        scheduleScope: "4 sesiones clave esta semana",
        baselineSummary: "Martes técnica/CSS, jueves tempo 40 km, sábado resistencia bici, domingo natación suave.",
        triggerSignal: "Sesión del jueves cancelada por trabajo",
        changeHeadline: "Jue → Descanso · Sáb bici → Brick compacto bici-carrera",
        coachReason:
          "Sin forzar el jueves por la noche, el sábado pasa a brick compacto bici-carrera y se mantienen martes y domingo de natación.",
        days: [
          { id: "tue", day: "Mar", discipline: "swim", disciplineLabel: "Natación", title: "Técnica + CSS", role: "Protegida" },
          {
            id: "thu",
            day: "Jue",
            discipline: "bike",
            disciplineLabel: "Bici",
            title: "Tempo bici 40 km",
            role: "Calidad semanal",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Descanso",
              toTitle: "Cambiado a descanso",
              toRole: "Adaptado al horario",
            },
          },
          {
            id: "sat",
            day: "Sáb",
            discipline: "bike",
            disciplineLabel: "Bici",
            title: "Bici de resistencia",
            role: "Solo ciclismo",
            changed: {
              toDiscipline: "brick",
              toDisciplineLabel: "Brick",
              toTitle: "Brick compacto bici → carrera",
              toRole: "Ensayar 40 km → 10 km",
            },
          },
          { id: "sun", day: "Dom", discipline: "swim", disciplineLabel: "Natación", title: "Natación suave", role: "Recuperación" },
        ],
      },
      {
        id: "ambitious",
        label: "6 días/sem. (mejorar 10 km)",
        scheduleScope: "4 sesiones clave esta semana",
        baselineSummary: "Martes umbral CSS, jueves intervalos bici, sábado brick olímpico, domingo umbral 10 km.",
        triggerSignal: "Intervalos de bici del jueves cancelados",
        changeHeadline: "Jue → Descanso · Dom umbral 10 km → Carrera suave",
        coachReason:
          "Evitamos apilar dos días muy duros el fin de semana: se mantienen martes y el brick del sábado, y el domingo baja a rodaje suave.",
        days: [
          { id: "tue", day: "Mar", discipline: "swim", disciplineLabel: "Natación", title: "Serie umbral CSS", role: "Protegida" },
          {
            id: "thu",
            day: "Jue",
            discipline: "bike",
            disciplineLabel: "Bici",
            title: "Intervalos umbral bici",
            role: "Intensidad semanal",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Descanso",
              toTitle: "Cambiado a descanso",
              toRole: "No sobrecargar el fin de semana",
            },
          },
          { id: "sat", day: "Sáb", discipline: "brick", disciplineLabel: "Brick", title: "Brick olímpico", role: "Sesión clave protegida" },
          {
            id: "sun",
            day: "Dom",
            discipline: "run",
            disciplineLabel: "Carrera",
            title: "Umbral 10 km",
            role: "Alta intensidad",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Suave",
              toTitle: "Carrera aeróbica suave",
              toRole: "Evitar sobrecarga",
            },
          },
        ],
      },
    ],
  },
  "swim-training-plan": {
    sharedGoal: "Misma meta: mejorar el ritmo continuo en 1500 m",
    changeToggle: "Solo 2 días de piscina esta semana",
    profiles: [
      {
        id: "steady",
        label: "Suelo nadar 3 días/sem.",
        scheduleScope: "Semana completa de 3 sesiones (2 días de piscina tras ajuste)",
        baselineSummary: "Martes aeróbico suave, jueves serie CSS y sábado fondo continuo.",
        triggerSignal: "Días de piscina reducidos de 3 a 2",
        changeHeadline: "Técnica en martes · Sin sábado · Proteger CSS el jueves",
        coachReason:
          "Con solo martes y jueves disponibles, sumamos técnica al calentamiento del martes, protegemos el CSS del jueves y omitimos el sábado sin forzar metros.",
        days: [
          {
            id: "tue",
            day: "Mar",
            discipline: "swim",
            disciplineLabel: "Natación",
            title: "Aeróbico suave",
            role: "Ritmo constante",
            changed: {
              toDiscipline: "swim",
              toDisciplineLabel: "Natación",
              toTitle: "Técnica + aeróbico continuo",
              toRole: "Unir gesto y base",
            },
          },
          { id: "thu", day: "Jue", discipline: "swim", disciplineLabel: "Natación", title: "Serie umbral CSS", role: "Protegida" },
          {
            id: "sat",
            day: "Sáb",
            discipline: "swim",
            disciplineLabel: "Natación",
            title: "Fondo continuo",
            role: "Brazada sostenida",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "En seco",
              toTitle: "Sin piscina · Movilidad de hombros",
              toRole: "Sin forzar volumen",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "Suelo nadar 4 días/sem.",
        scheduleScope: "Semana completa de 4 sesiones (2 días de piscina tras ajuste)",
        baselineSummary: "Lunes técnica/patada, miércoles ritmo continuo, viernes serie CSS, domingo largo.",
        triggerSignal: "Días de piscina reducidos de 4 a 2",
        changeHeadline: "Sin lunes y domingo aplazado · Mantener miércoles y viernes",
        coachReason:
          "Con dos huecos únicamente, conservamos ritmo continuo el miércoles y CSS el viernes, quitando lunes y aplazando domingo.",
        days: [
          {
            id: "mon",
            day: "Lun",
            discipline: "swim",
            disciplineLabel: "Natación",
            title: "Técnica y patada",
            role: "Mecánica",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Descanso",
              toTitle: "Sin piscina",
              toRole: "Reservar los 2 días clave",
            },
          },
          { id: "wed", day: "Mié", discipline: "swim", disciplineLabel: "Natación", title: "Nado a ritmo continuo", role: "Protegida" },
          { id: "fri", day: "Vie", discipline: "swim", disciplineLabel: "Natación", title: "Serie umbral CSS", role: "Protegida" },
          {
            id: "sun",
            day: "Dom",
            discipline: "swim",
            disciplineLabel: "Natación",
            title: "Aguas abiertas / largo",
            role: "Resistencia",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Aplazado",
              toTitle: "Pasado a la próxima semana",
              toRole: "Mantener frescura",
            },
          },
        ],
      },
    ],
  },
};

const SPORT_CONTENT_PT_BR: Record<EndurancePlanHubSlug, SportDemoContent> = {
  "cycling-training-plan": {
    sharedGoal: "Mesma meta: preparar um pedal de 100 km",
    changeToggle: "Pedal em grupo forte fora do previsto na quarta",
    profiles: [
      {
        id: "steady",
        label: "Posso pedalar 3 dias/sem.",
        scheduleScope: "Semana completa de 3 pedais",
        baselineSummary: "Terça base aeróbica, quinta limiar FTP e sábado pedal longo.",
        triggerSignal: "Pedal forte extra na quarta",
        changeHeadline: "Qui: Limiar FTP → Giro leve regenerativo",
        coachReason:
          "Com o pedal intenso extra na quarta, trocar o limiar de quinta por giro leve protege seu pedal longo de sábado.",
        days: [
          { id: "tue", day: "Ter", discipline: "bike", disciplineLabel: "Bike", title: "Pedal aeróbico", role: "Base aeróbica" },
          {
            id: "thu",
            day: "Qui",
            discipline: "bike",
            disciplineLabel: "Bike",
            title: "Intervalos limiar FTP",
            role: "Treino chave",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Recup.",
              toTitle: "Giro leve regenerativo",
              toRole: "Proteger o longo de sábado",
            },
          },
          { id: "sat", day: "Sáb", discipline: "bike", disciplineLabel: "Bike", title: "Pedal longo", role: "Protegido" },
        ],
      },
      {
        id: "ambitious",
        label: "Posso pedalar 5 dias/sem.",
        scheduleScope: "Semana completa de 5 pedais",
        baselineSummary: "Terça limiar, quarta aeróbico, quinta tempo em subida, sábado 100 km e domingo leve.",
        triggerSignal: "Quarta leve virou pedal em grupo forte",
        changeHeadline: "Qui: Tempo em subida → Aeróbico leve",
        coachReason:
          "Depois de terça e quarta intensas, baixar quinta para aeróbico leve evita três dias fortes seguidos e preserva os 100 km de sábado.",
        days: [
          { id: "tue", day: "Ter", discipline: "bike", disciplineLabel: "Bike", title: "Intervalos limiar FTP", role: "Limiar" },
          { id: "wed", day: "Qua", discipline: "bike", disciplineLabel: "Bike", title: "Aeróbico leve", role: "Base aeróbica", roleWhenChanged: "Virou treino forte em grupo" },
          {
            id: "thu",
            day: "Qui",
            discipline: "bike",
            disciplineLabel: "Bike",
            title: "Tempo em subida",
            role: "Bloco tempo",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Aeróbico",
              toTitle: "Giro aeróbico leve",
              toRole: "Evitar 3 dias duros seguidos",
            },
          },
          { id: "sat", day: "Sáb", discipline: "bike", disciplineLabel: "Bike", title: "Longo de 100 km", role: "Protegido" },
          { id: "sun", day: "Dom", discipline: "recovery", disciplineLabel: "Recup.", title: "Soltura leve", role: "Aliviar pernas" },
        ],
      },
    ],
  },
  "ironman-70-3-training-plan": {
    sharedGoal: "Mesma meta: concluir o IRONMAN 70.3",
    changeToggle: "Pedal de 90 km no sábado pesou mais que o previsto",
    profiles: [
      {
        id: "steady",
        label: "6 treinos/sem. (primeiro 70.3)",
        scheduleScope: "4 treinos-chave nesta semana",
        baselineSummary: "Natação quarta, bike quinta, pedal longo sábado e corrida longa domingo.",
        triggerSignal: "Pedal de 90 km acima do desgaste previsto",
        changeHeadline: "Dom: Corrida longa → Corrida leve e mais curta",
        coachReason:
          "As três modalidades dividem a mesma recuperação: encurtar domingo para corrida leve protege as pernas sem mexer em quarta e quinta.",
        days: [
          { id: "wed", day: "Qua", discipline: "swim", disciplineLabel: "Natação", title: "Nado contínuo", role: "Ritmo 1,9 km" },
          { id: "thu", day: "Qui", discipline: "bike", disciplineLabel: "Bike", title: "Bike controlada", role: "Carga estável" },
          { id: "sat", day: "Sáb", discipline: "bike", disciplineLabel: "Bike", title: "Pedal longo 70.3", role: "Treino chave bike", roleWhenChanged: "Mais pesado que o previsto" },
          {
            id: "sun",
            day: "Dom",
            discipline: "run",
            disciplineLabel: "Corrida",
            title: "Corrida longa",
            role: "Base 21,1 km",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Leve",
              toTitle: "Corrida aeróbica leve e curta",
              toRole: "Reduzir impacto",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "8 treinos/sem. (experiente)",
        scheduleScope: "4 treinos-chave nesta semana",
        baselineSummary: "Terça águas abertas, quinta sweet-spot, sábado nutrição, domingo transição com ritmo de prova.",
        triggerSignal: "Sábado rápido elevou a fadiga",
        changeHeadline: "Dom: Transição com ritmo de prova → Corrida leve pura",
        coachReason:
          "Sábado já entregou forte estímulo: tirar as acelerações de domingo protege terça e quinta da próxima semana.",
        days: [
          { id: "tue", day: "Ter", discipline: "swim", disciplineLabel: "Natação", title: "Ritmo águas abertas", role: "Cruzeiro" },
          { id: "thu", day: "Qui", discipline: "bike", disciplineLabel: "Bike", title: "Sweet-spot 70.3", role: "Posição aero" },
          { id: "sat", day: "Sáb", discipline: "bike", disciplineLabel: "Bike", title: "Longo + nutrição", role: "Simulação de prova", roleWhenChanged: "Carga mais alta" },
          {
            id: "sun",
            day: "Dom",
            discipline: "brick",
            disciplineLabel: "Transição",
            title: "Longo com ritmo de prova",
            role: "Ritmo sob fadiga",
            changed: {
              toDiscipline: "run",
              toDisciplineLabel: "Leve",
              toTitle: "Corrida leve (sem acelerações)",
              toRole: "Proteger recuperação",
            },
          },
        ],
      },
    ],
  },
  "olympic-triathlon-training-plan": {
    sharedGoal: "Mesma meta: concluir um triatlo olímpico",
    changeToggle: "Hora extra na quinta: sem tempo para treinar",
    profiles: [
      {
        id: "steady",
        label: "5 dias/sem. (rotina corrida)",
        scheduleScope: "4 treinos-chave nesta semana",
        baselineSummary: "Terça técnica/CSS, quinta tempo 40 km, sábado resistência bike, domingo natação leve.",
        triggerSignal: "Treino de quinta cancelado pelo trabalho",
        changeHeadline: "Qui → Descanso · Sáb bike → Transição compacta bike-corrida",
        coachReason:
          "Sem compensar tarde da noite na quinta, sábado vira transição compacta bike-corrida mantendo terça e domingo na água.",
        days: [
          { id: "tue", day: "Ter", discipline: "swim", disciplineLabel: "Natação", title: "Técnica + CSS", role: "Protegido" },
          {
            id: "thu",
            day: "Qui",
            discipline: "bike",
            disciplineLabel: "Bike",
            title: "Tempo bike 40 km",
            role: "Qualidade semanal",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Descanso",
              toTitle: "Mudado para descanso",
              toRole: "Ajustado à agenda",
            },
          },
          {
            id: "sat",
            day: "Sáb",
            discipline: "bike",
            disciplineLabel: "Bike",
            title: "Bike de resistência",
            role: "Só ciclismo",
            changed: {
              toDiscipline: "brick",
              toDisciplineLabel: "Transição",
              toTitle: "Transição compacta bike → corrida",
              toRole: "Treinar troca 40 km → 10 km",
            },
          },
          { id: "sun", day: "Dom", discipline: "swim", disciplineLabel: "Natação", title: "Natação leve", role: "Recuperação" },
        ],
      },
      {
        id: "ambitious",
        label: "6 dias/sem. (velocidade 10 km)",
        scheduleScope: "4 treinos-chave nesta semana",
        baselineSummary: "Terça limiar CSS, quinta intervalos bike, sábado transição olímpica, domingo limiar 10 km.",
        triggerSignal: "Intervalos de quinta cancelados",
        changeHeadline: "Qui → Descanso · Dom limiar 10 km → Corrida leve",
        coachReason:
          "Evitamos empilhar dois dias intensos no fim de semana: ficam terça e a transição de sábado, e domingo baixa para corrida leve.",
        days: [
          { id: "tue", day: "Ter", discipline: "swim", disciplineLabel: "Natação", title: "Série limiar CSS", role: "Protegido" },
          {
            id: "thu",
            day: "Qui",
            discipline: "bike",
            disciplineLabel: "Bike",
            title: "Intervalos limiar bike",
            role: "Intensidade semanal",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Descanso",
              toTitle: "Mudado para descanso",
              toRole: "Sem sobrecarregar o fim de semana",
            },
          },
          { id: "sat", day: "Sáb", discipline: "brick", disciplineLabel: "Transição", title: "Transição olímpica", role: "Treino chave protegido" },
          {
            id: "sun",
            day: "Dom",
            discipline: "run",
            disciplineLabel: "Corrida",
            title: "Limiar 10 km",
            role: "Alta intensidade",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Leve",
              toTitle: "Corrida aeróbica leve",
              toRole: "Evitar sobrecarga",
            },
          },
        ],
      },
    ],
  },
  "swim-training-plan": {
    sharedGoal: "Mesma meta: melhorar o ritmo contínuo nos 1500 m",
    changeToggle: "Apenas 2 dias de piscina nesta semana",
    profiles: [
      {
        id: "steady",
        label: "Normalmente nado 3 dias/sem.",
        scheduleScope: "Semana completa de 3 treinos (2 dias de piscina após ajuste)",
        baselineSummary: "Terça aeróbico leve, quinta série CSS e sábado resistência contínua.",
        triggerSignal: "Dias de piscina caíram de 3 para 2",
        changeHeadline: "Educativos na terça · Sem sábado · Proteger CSS na quinta",
        coachReason:
          "Com apenas terça e quinta disponíveis, juntamos técnica ao aquecimento de terça, protegemos o CSS de quinta e pulamos sábado sem forçar metros.",
        days: [
          {
            id: "tue",
            day: "Ter",
            discipline: "swim",
            disciplineLabel: "Natação",
            title: "Aeróbico leve",
            role: "Ritmo constante",
            changed: {
              toDiscipline: "swim",
              toDisciplineLabel: "Natação",
              toTitle: "Educativos + aeróbico contínuo",
              toRole: "Técnica e base juntas",
            },
          },
          { id: "thu", day: "Qui", discipline: "swim", disciplineLabel: "Natação", title: "Série limiar CSS", role: "Protegido" },
          {
            id: "sat",
            day: "Sáb",
            discipline: "swim",
            disciplineLabel: "Natação",
            title: "Resistência contínua",
            role: "Braçada sustentada",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Fora d’água",
              toTitle: "Sem piscina · Mobilidade de ombros",
              toRole: "Sem forçar volume",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "Normalmente nado 4 dias/sem.",
        scheduleScope: "Semana completa de 4 treinos (2 dias de piscina após ajuste)",
        baselineSummary: "Segunda educativos/perna, quarta ritmo contínuo, sexta série CSS, domingo longo.",
        triggerSignal: "Dias de piscina caíram de 4 para 2",
        changeHeadline: "Sem segunda e domingo adiado · Manter quarta e sexta",
        coachReason:
          "Com só duas idas à piscina, preservamos ritmo contínuo na quarta e CSS na sexta, tirando segunda e adiando domingo.",
        days: [
          {
            id: "mon",
            day: "Seg",
            discipline: "swim",
            disciplineLabel: "Natação",
            title: "Educativos e pernada",
            role: "Técnica",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Descanso",
              toTitle: "Sem piscina",
              toRole: "Focar nos 2 treinos-chave",
            },
          },
          { id: "wed", day: "Qua", discipline: "swim", disciplineLabel: "Natação", title: "Nado em ritmo contínuo", role: "Protegido" },
          { id: "fri", day: "Sex", discipline: "swim", disciplineLabel: "Natação", title: "Série limiar CSS", role: "Protegido" },
          {
            id: "sun",
            day: "Dom",
            discipline: "swim",
            disciplineLabel: "Natação",
            title: "Águas abertas / longo",
            role: "Resistência",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Adiado",
              toTitle: "Transferido para a próxima semana",
              toRole: "Manter frescor",
            },
          },
        ],
      },
    ],
  },
};

const SPORT_CONTENT_IT: Record<EndurancePlanHubSlug, SportDemoContent> = {
  "cycling-training-plan": {
    sharedGoal: "Stesso obiettivo: preparare un’uscita da 100 km",
    changeToggle: "Uscita di gruppo intensa imprevista mercoledì",
    profiles: [
      {
        id: "steady",
        label: "Posso uscire 3 giorni/sett.",
        scheduleScope: "Settimana completa di 3 uscite",
        baselineSummary: "Martedì fondo aerobico, giovedì soglia FTP e sabato lungo.",
        triggerSignal: "Uscita intensa aggiunta mercoledì",
        changeHeadline: "Gio: Soglia FTP → Scarico agile",
        coachReason:
          "Dopo l’uscita intensa di mercoledì, trasformare la soglia del giovedì in scarico agile protegge il lungo del sabato.",
        days: [
          { id: "tue", day: "Mar", discipline: "bike", disciplineLabel: "Bici", title: "Fondo aerobico", role: "Base aerobica" },
          {
            id: "thu",
            day: "Gio",
            discipline: "bike",
            disciplineLabel: "Bici",
            title: "Ripetute soglia FTP",
            role: "Seduta chiave",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Scarico",
              toTitle: "Uscita agile di recupero",
              toRole: "Proteggere il lungo di sabato",
            },
          },
          { id: "sat", day: "Sab", discipline: "bike", disciplineLabel: "Bici", title: "Lungo di resistenza", role: "Protetta" },
        ],
      },
      {
        id: "ambitious",
        label: "Posso uscire 5 giorni/sett.",
        scheduleScope: "Settimana completa di 5 uscite",
        baselineSummary: "Martedì soglia, mercoledì aerobico, giovedì medio in salita, sabato 100 km, domenica facile.",
        triggerSignal: "Mercoledì aerobico diventato uscita dura di gruppo",
        changeHeadline: "Gio: Medio in salita → Fondo lento",
        coachReason:
          "Dopo martedì e mercoledì impegnativi, alleggerire giovedì evita tre giorni duri di fila e tutela i 100 km di sabato.",
        days: [
          { id: "tue", day: "Mar", discipline: "bike", disciplineLabel: "Bici", title: "Ripetute soglia FTP", role: "Soglia" },
          { id: "wed", day: "Mer", discipline: "bike", disciplineLabel: "Bici", title: "Aerobico facile", role: "Base aerobica", roleWhenChanged: "Diventata uscita dura" },
          {
            id: "thu",
            day: "Gio",
            discipline: "bike",
            disciplineLabel: "Bici",
            title: "Medio in salita",
            role: "Blocco tempo",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Aerobico",
              toTitle: "Fondo aerobico leggero",
              toRole: "Evitare 3 giorni duri di fila",
            },
          },
          { id: "sat", day: "Sab", discipline: "bike", disciplineLabel: "Bici", title: "Lungo 100 km", role: "Protetta" },
          { id: "sun", day: "Dom", discipline: "recovery", disciplineLabel: "Scarico", title: "Sgambata facile", role: "Sciogliere le gambe" },
        ],
      },
    ],
  },
  "ironman-70-3-training-plan": {
    sharedGoal: "Stesso obiettivo: finire l’IRONMAN 70.3",
    changeToggle: "Il lungo da 90 km di sabato è pesato più del previsto",
    profiles: [
      {
        id: "steady",
        label: "6 sedute/sett. (primo 70.3)",
        scheduleScope: "4 sedute chiave questa settimana",
        baselineSummary: "Nuoto mercoledì, bici giovedì, lungo bici sabato e corsa lunga domenica.",
        triggerSignal: "Carico bici da 90 km sopra le attese",
        changeHeadline: "Dom: Corsa lunga → Corsa facile e ridotta",
        coachReason:
          "I tre sport condividono il recupero: accorciare domenica in corsa facile tutela le gambe lasciando intatti mercoledì e giovedì.",
        days: [
          { id: "wed", day: "Mer", discipline: "swim", disciplineLabel: "Nuoto", title: "Nuoto continuo", role: "Ritmo 1,9 km" },
          { id: "thu", day: "Gio", discipline: "bike", disciplineLabel: "Bici", title: "Bici controllata", role: "Carico stabile" },
          { id: "sat", day: "Sab", discipline: "bike", disciplineLabel: "Bici", title: "Lungo bici 70.3", role: "Seduta chiave bici", roleWhenChanged: "Più duro del previsto" },
          {
            id: "sun",
            day: "Dom",
            discipline: "run",
            disciplineLabel: "Corsa",
            title: "Lungo di corsa",
            role: "Base 21,1 km",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Facile",
              toTitle: "Corsa aerobica facile e corta",
              toRole: "Limitare l’impatto",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "8 sedute/sett. (esperto)",
        scheduleScope: "4 sedute chiave questa settimana",
        baselineSummary: "Martedì acque libere, giovedì sweet-spot, sabato nutrizione, domenica combinato a ritmo gara.",
        triggerSignal: "Sabato veloce aumenta la fatica combinata",
        changeHeadline: "Dom: Combinato ritmo gara → Solo corsa facile",
        coachReason:
          "Sabato ha già dato un forte stimolo: togliere i cambi di ritmo domenica protegge martedì e giovedì della settimana prossima.",
        days: [
          { id: "tue", day: "Mar", discipline: "swim", disciplineLabel: "Nuoto", title: "Ritmo acque libere", role: "Crociera" },
          { id: "thu", day: "Gio", discipline: "bike", disciplineLabel: "Bici", title: "Sweet-spot 70.3", role: "Tenuta aero" },
          { id: "sat", day: "Sab", discipline: "bike", disciplineLabel: "Bici", title: "Lungo + nutrizione", role: "Simulazione gara", roleWhenChanged: "Carico più alto" },
          {
            id: "sun",
            day: "Dom",
            discipline: "brick",
            disciplineLabel: "Combinato",
            title: "Lungo con blocchi ritmo gara",
            role: "Ritmo su fatica",
            changed: {
              toDiscipline: "run",
              toDisciplineLabel: "Facile",
              toTitle: "Corsa facile (senza variazioni)",
              toRole: "Tutelare il recupero",
            },
          },
        ],
      },
    ],
  },
  "olympic-triathlon-training-plan": {
    sharedGoal: "Stesso obiettivo: finire un triathlon olimpico",
    changeToggle: "Straordinari giovedì: niente tempo per allenarsi",
    profiles: [
      {
        id: "steady",
        label: "5 giorni/sett. (settimana piena)",
        scheduleScope: "4 sedute chiave questa settimana",
        baselineSummary: "Martedì tecnica/CSS, giovedì medio 40 km, sabato fondo bici, domenica nuoto facile.",
        triggerSignal: "Seduta di giovedì saltata per lavoro",
        changeHeadline: "Gio → Riposo · Sab bici → Combinato compatto bici-corsa",
        coachReason:
          "Senza forzare giovedì sera, sabato diventa un combinato compatto bici-corsa mantenendo martedì e domenica in acqua.",
        days: [
          { id: "tue", day: "Mar", discipline: "swim", disciplineLabel: "Nuoto", title: "Tecnica + CSS", role: "Protetta" },
          {
            id: "thu",
            day: "Gio",
            discipline: "bike",
            disciplineLabel: "Bici",
            title: "Medio bici 40 km",
            role: "Qualità settimanale",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Riposo",
              toTitle: "Spostato a riposo",
              toRole: "Rispettare gli impegni",
            },
          },
          {
            id: "sat",
            day: "Sab",
            discipline: "bike",
            disciplineLabel: "Bici",
            title: "Fondo bici",
            role: "Solo bici",
            changed: {
              toDiscipline: "brick",
              toDisciplineLabel: "Combinato",
              toTitle: "Combinato compatto bici → corsa",
              toRole: "Provare 40 km → 10 km",
            },
          },
          { id: "sun", day: "Dom", discipline: "swim", disciplineLabel: "Nuoto", title: "Nuoto facile", role: "Recupero" },
        ],
      },
      {
        id: "ambitious",
        label: "6 giorni/sett. (velocità 10 km)",
        scheduleScope: "4 sedute chiave questa settimana",
        baselineSummary: "Martedì soglia CSS, giovedì ripetute bici, sabato combinato olimpico, domenica soglia 10 km.",
        triggerSignal: "Ripetute bici di giovedì saltate",
        changeHeadline: "Gio → Riposo · Dom soglia 10 km → Corsa facile",
        coachReason:
          "Evitiamo di accumulare due giorni duri nel weekend: restano martedì e il combinato di sabato, mentre domenica diventa corsa facile.",
        days: [
          { id: "tue", day: "Mar", discipline: "swim", disciplineLabel: "Nuoto", title: "Serie soglia CSS", role: "Protetta" },
          {
            id: "thu",
            day: "Gio",
            discipline: "bike",
            disciplineLabel: "Bici",
            title: "Ripetute soglia bici",
            role: "Intensità settimanale",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Riposo",
              toTitle: "Spostato a riposo",
              toRole: "Non sovraccaricare il weekend",
            },
          },
          { id: "sat", day: "Sab", discipline: "brick", disciplineLabel: "Combinato", title: "Combinato olimpico", role: "Seduta chiave protetta" },
          {
            id: "sun",
            day: "Dom",
            discipline: "run",
            disciplineLabel: "Corsa",
            title: "Soglia 10 km",
            role: "Alta intensità",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Facile",
              toTitle: "Corsa aerobica facile",
              toRole: "Evitare sovraccarico",
            },
          },
        ],
      },
    ],
  },
  "swim-training-plan": {
    sharedGoal: "Stesso obiettivo: migliorare il passo continuo sui 1500 m",
    changeToggle: "Solo 2 giorni in piscina questa settimana",
    profiles: [
      {
        id: "steady",
        label: "Di solito nuoto 3 giorni/sett.",
        scheduleScope: "Settimana completa di 3 sedute (2 in vasca dopo modifica)",
        baselineSummary: "Martedì aerobico facile, giovedì serie CSS e sabato fondo continuo.",
        triggerSignal: "Giorni in vasca ridotti da 3 a 2",
        changeHeadline: "Tecnica martedì · Niente sabato · Proteggere CSS giovedì",
        coachReason:
          "Con soli martedì e giovedì in vasca, uniamo tecnica al riscaldamento di martedì, proteggiamo la serie CSS giovedì e saltiamo sabato senza forzare i metri.",
        days: [
          {
            id: "tue",
            day: "Mar",
            discipline: "swim",
            disciplineLabel: "Nuoto",
            title: "Aerobico facile",
            role: "Ritmo regolare",
            changed: {
              toDiscipline: "swim",
              toDisciplineLabel: "Nuoto",
              toTitle: "Tecnica + aerobico continuo",
              toRole: "Gesto e base insieme",
            },
          },
          { id: "thu", day: "Gio", discipline: "swim", disciplineLabel: "Nuoto", title: "Serie soglia CSS", role: "Protetta" },
          {
            id: "sat",
            day: "Sab",
            discipline: "swim",
            disciplineLabel: "Nuoto",
            title: "Fondo continuo",
            role: "Continuità",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "A secco",
              toTitle: "Niente vasca · Mobilità spalle",
              toRole: "Senza forzare volume",
            },
          },
        ],
      },
      {
        id: "ambitious",
        label: "Di solito nuoto 4 giorni/sett.",
        scheduleScope: "Settimana completa di 4 sedute (2 in vasca dopo modifica)",
        baselineSummary: "Lunedì tecnica/gambe, mercoledì ritmo continuo, venerdì serie CSS, domenica lungo.",
        triggerSignal: "Giorni in vasca ridotti da 4 a 2",
        changeHeadline: "Niente lunedì e domenica rinviata · Restano mercoledì e venerdì",
        coachReason:
          "Con due ingressi soltanto, manteniamo ritmo continuo mercoledì e CSS venerdì, togliendo lunedì e rinviando domenica.",
        days: [
          {
            id: "mon",
            day: "Lun",
            discipline: "swim",
            disciplineLabel: "Nuoto",
            title: "Tecnica e gambe",
            role: "Meccanica",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Riposo",
              toTitle: "Niente vasca",
              toRole: "Priorità alle 2 sedute chiave",
            },
          },
          { id: "wed", day: "Mer", discipline: "swim", disciplineLabel: "Nuoto", title: "Nuoto a ritmo continuo", role: "Protetta" },
          { id: "fri", day: "Ven", discipline: "swim", disciplineLabel: "Nuoto", title: "Serie soglia CSS", role: "Protetta" },
          {
            id: "sun",
            day: "Dom",
            discipline: "swim",
            disciplineLabel: "Nuoto",
            title: "Acque libere / lungo",
            role: "Endurance",
            changed: {
              toDiscipline: "recovery",
              toDisciplineLabel: "Rinviato",
              toTitle: "Rimandato alla prossima settimana",
              toRole: "Restare freschi",
            },
          },
        ],
      },
    ],
  },
};

export function getAdaptivePlanDemoCopy(
  slug: EndurancePlanHubSlug,
  lang: string,
): SportAdaptiveDemoCopy {
  const chrome = CHROME_BY_LOCALE[lang] ?? CHROME_BY_LOCALE.en;
  const contentMap =
    lang === "zh"
      ? SPORT_CONTENT_ZH
      : lang === "zh-hant"
        ? SPORT_CONTENT_ZH_HANT
        : lang === "ja"
          ? SPORT_CONTENT_JA
          : lang === "ko"
            ? SPORT_CONTENT_KO
            : lang === "de"
              ? SPORT_CONTENT_DE
              : lang === "fr"
                ? SPORT_CONTENT_FR
                : lang === "es"
                  ? SPORT_CONTENT_ES
                  : lang === "pt-BR"
                    ? SPORT_CONTENT_PT_BR
                    : lang === "it"
                      ? SPORT_CONTENT_IT
                      : SPORT_CONTENT_EN;
  const sportContent = contentMap[slug];

  return {
    ...chrome,
    sharedGoal: sportContent.sharedGoal,
    changeToggle: sportContent.changeToggle,
    profiles: sportContent.profiles,
  };
}

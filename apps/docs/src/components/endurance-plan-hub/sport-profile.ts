import type { LocalizedProductSurface } from "@/components/endurance-hub/EnduranceHubPrimitives";
import type {
  EndurancePlanHub,
  EndurancePlanHubSlug,
} from "@/lib/endurance-plan-hubs";

export type WeekRange = {
  start: number;
  end: number;
};

export type RaceDistanceSplit = {
  discipline: "swim" | "bike" | "run";
  value: string;
};

export type SportProfile = {
  slug: EndurancePlanHubSlug;
  timelineMode: "sequential" | "overlapping";
  metricAnchors: readonly string[];
  raceSplits: readonly RaceDistanceSplit[];
  raceTotalLabel?: string;
  surfaceOrder: readonly LocalizedProductSurface[];
  coachHref: string;
  appPlanDistance?: string;
};

export type HubUiMicroCopy = {
  jumpAria: string;
  jumpPhases: string;
  jumpMethod: string;
  jumpFit: string;
  jumpHowTo: string;
  jumpAi: string;
  jumpFaq: string;
  phaseTablistAria: string;
  allPhasesLabel: string;
  phaseTableCaption: string;
  colWeeks: string;
  colPhase: string;
  colFocus: string;
  timelineTrackLabel: string;
  overlappingTrackNote: string;
  selectedPhaseLabel: string;
  productTabsAria: string;
  surfaceLabels: Record<LocalizedProductSurface, string>;
  disciplines: Record<"swim" | "bike" | "run" | "total", string>;
  anchorsLabel: string;
  zoomPreviewLabel: string;
  closePreviewLabel: string;
  heroDestinationNote: string;
};

const SPORT_PROFILES: Record<EndurancePlanHubSlug, SportProfile> = {
  "cycling-training-plan": {
    slug: "cycling-training-plan",
    timelineMode: "sequential",
    metricAnchors: ["FTP / CP", "TSS", "CTL · ATL · TSB"],
    raceSplits: [],
    surfaceOrder: ["calendar", "analysis", "coach"],
    coachHref: "/ai-coach/cycling-coach",
  },
  "ironman-70-3-training-plan": {
    slug: "ironman-70-3-training-plan",
    timelineMode: "sequential",
    metricAnchors: ["FTP", "TSS", "CTL · ATL · TSB"],
    raceSplits: [
      { discipline: "swim", value: "1.9 km" },
      { discipline: "bike", value: "90 km" },
      { discipline: "run", value: "21.1 km" },
    ],
    raceTotalLabel: "113 km",
    surfaceOrder: ["analysis", "calendar", "coach"],
    coachHref: "/ai-training-plan",
    appPlanDistance: "IRONMAN 70.3",
  },
  "olympic-triathlon-training-plan": {
    slug: "olympic-triathlon-training-plan",
    timelineMode: "sequential",
    metricAnchors: ["CSS", "FTP", "CTL · ATL · TSB"],
    raceSplits: [
      { discipline: "swim", value: "1.5 km" },
      { discipline: "bike", value: "40 km" },
      { discipline: "run", value: "10 km" },
    ],
    raceTotalLabel: "51.5 km",
    surfaceOrder: ["calendar", "analysis", "coach"],
    coachHref: "/ai-training-plan",
    appPlanDistance: "Olympic Triathlon",
  },
  "swim-training-plan": {
    slug: "swim-training-plan",
    timelineMode: "overlapping",
    metricAnchors: ["CSS", "sTSS", "CTL · ATL · TSB"],
    raceSplits: [],
    surfaceOrder: ["analysis", "calendar", "coach"],
    coachHref: "/ai-training-plan",
  },
};

const SURFACE_ADDRESSES: Record<LocalizedProductSurface, string> = {
  calendar: "app.trainingload.ai/calendar",
  analysis: "app.trainingload.ai/overview",
  coach: "app.trainingload.ai/ai-coach",
  home: "app.trainingload.ai",
};

const MICRO_COPY_BY_LOCALE: Record<string, HubUiMicroCopy> = {
  en: {
    jumpAria: "On this page",
    jumpPhases: "Phases",
    jumpMethod: "Load method",
    jumpFit: "Who it’s for",
    jumpHowTo: "How to start",
    jumpAi: "AI loop",
    jumpFaq: "FAQ",
    phaseTablistAria: "Filter training phases",
    allPhasesLabel: "All phases",
    phaseTableCaption: "Phase progression overview",
    colWeeks: "Weeks",
    colPhase: "Phase",
    colFocus: "Training focus",
    timelineTrackLabel: "Phase timeline",
    overlappingTrackNote: "Overlapping blocks",
    selectedPhaseLabel: "Selected phase",
    productTabsAria: "App views",
    surfaceLabels: {
      calendar: "Live calendar",
      analysis: "Load & PMC",
      coach: "AI Coach",
      home: "Overview",
    },
    disciplines: {
      swim: "Swim",
      bike: "Bike",
      run: "Run",
      total: "Total",
    },
    anchorsLabel: "Key anchors",
    zoomPreviewLabel: "Inspect full screen",
    closePreviewLabel: "Close preview",
    heroDestinationNote:
      "Sign in to open AI Coach, build upcoming sessions, and update your calendar only when you confirm.",
  },
  zh: {
    jumpAria: "本页导航",
    jumpPhases: "分期节奏",
    jumpMethod: "负荷方法",
    jumpFit: "适用人群",
    jumpHowTo: "如何开始",
    jumpAi: "AI 调整",
    jumpFaq: "常见问题",
    phaseTablistAria: "按训练阶段筛选",
    allPhasesLabel: "全部阶段",
    phaseTableCaption: "分期推进总览",
    colWeeks: "周次",
    colPhase: "阶段",
    colFocus: "阶段重点",
    timelineTrackLabel: "分期时间轴",
    overlappingTrackNote: "阶段重叠推进",
    selectedPhaseLabel: "当前查看阶段",
    productTabsAria: "应用界面预览",
    surfaceLabels: {
      calendar: "实时日历",
      analysis: "负荷与 PMC",
      coach: "AI 教练",
      home: "概览",
    },
    disciplines: {
      swim: "游泳",
      bike: "骑行",
      run: "跑步",
      total: "总计",
    },
    anchorsLabel: "核心指标",
    zoomPreviewLabel: "放大查看完整界面",
    closePreviewLabel: "关闭预览",
    heroDestinationNote: "登录后进入 AI 教练定制近期课表，确认后写入你的主计划日历。",
  },
  "zh-hant": {
    jumpAria: "本頁導覽",
    jumpPhases: "分期節奏",
    jumpMethod: "負荷方法",
    jumpFit: "適用對象",
    jumpHowTo: "如何開始",
    jumpAi: "AI 調整",
    jumpFaq: "常見問題",
    phaseTablistAria: "依訓練階段篩選",
    allPhasesLabel: "全部階段",
    phaseTableCaption: "分期推進總覽",
    colWeeks: "週次",
    colPhase: "階段",
    colFocus: "階段重點",
    timelineTrackLabel: "分期時間軸",
    overlappingTrackNote: "階段重疊推進",
    selectedPhaseLabel: "目前檢視階段",
    productTabsAria: "應用程式畫面預覽",
    surfaceLabels: {
      calendar: "即時日曆",
      analysis: "負荷與 PMC",
      coach: "AI 教練",
      home: "總覽",
    },
    disciplines: {
      swim: "游泳",
      bike: "騎行",
      run: "跑步",
      total: "總計",
    },
    anchorsLabel: "核心指標",
    zoomPreviewLabel: "放大檢視完整畫面",
    closePreviewLabel: "關閉預覽",
    heroDestinationNote: "登入後進入 AI 教練客製近期課表，確認後寫入你的主計畫日曆。",
  },
  ja: {
    jumpAria: "ページ内ナビ",
    jumpPhases: "期分け",
    jumpMethod: "負荷設計",
    jumpFit: "対象者",
    jumpHowTo: "始め方",
    jumpAi: "AI 調整",
    jumpFaq: "FAQ",
    phaseTablistAria: "トレーニング期分けで絞り込み",
    allPhasesLabel: "すべて",
    phaseTableCaption: "フェーズ別構成",
    colWeeks: "週",
    colPhase: "フェーズ",
    colFocus: "主な狙い",
    timelineTrackLabel: "フェーズ構成",
    overlappingTrackNote: "並行フェーズ",
    selectedPhaseLabel: "選択中フェーズ",
    productTabsAria: "アプリ画面プレビュー",
    surfaceLabels: {
      calendar: "カレンダー",
      analysis: "負荷・PMC",
      coach: "AI コーチ",
      home: "概要",
    },
    disciplines: {
      swim: "スイム",
      bike: "バイク",
      run: "ラン",
      total: "合計",
    },
    anchorsLabel: "基準指標",
    zoomPreviewLabel: "画面を拡大表示",
    closePreviewLabel: "プレビューを閉じる",
    heroDestinationNote: "ログイン後、AI コーチで直近メニューを作成し、確認後にカレンダーへ反映されます。",
  },
  ko: {
    jumpAria: "페이지 이동",
    jumpPhases: "단계별 구성",
    jumpMethod: "부하 설계",
    jumpFit: "추천 대상",
    jumpHowTo: "시작 방법",
    jumpAi: "AI 조정",
    jumpFaq: "FAQ",
    phaseTablistAria: "훈련 단계 필터",
    allPhasesLabel: "전체 단계",
    phaseTableCaption: "단계별 진행 개요",
    colWeeks: "주차",
    colPhase: "단계",
    colFocus: "핵심 초점",
    timelineTrackLabel: "단계 타임라인",
    overlappingTrackNote: "중첩 진행",
    selectedPhaseLabel: "선택된 단계",
    productTabsAria: "앱 화면 미리보기",
    surfaceLabels: {
      calendar: "캘린더",
      analysis: "부하 · PMC",
      coach: "AI 코치",
      home: "개요",
    },
    disciplines: {
      swim: "수영",
      bike: "사이클",
      run: "러닝",
      total: "총거리",
    },
    anchorsLabel: "핵심 지표",
    zoomPreviewLabel: "전체 화면 확대",
    closePreviewLabel: "미리보기 닫기",
    heroDestinationNote: "로그인 후 AI 코치로 맞춤 일정을 만들고, 확인한 뒤 캘린더에 반영됩니다.",
  },
  de: {
    jumpAria: "Auf dieser Seite",
    jumpPhases: "Phasen",
    jumpMethod: "Methode",
    jumpFit: "Für wen",
    jumpHowTo: "Start",
    jumpAi: "KI-Loop",
    jumpFaq: "FAQ",
    phaseTablistAria: "Trainingsphasen filtern",
    allPhasesLabel: "Alle Phasen",
    phaseTableCaption: "Phasenübersicht",
    colWeeks: "Wochen",
    colPhase: "Phase",
    colFocus: "Fokus",
    timelineTrackLabel: "Phasen-Zeitstrahl",
    overlappingTrackNote: "Überlappende Blöcke",
    selectedPhaseLabel: "Aktive Phase",
    productTabsAria: "App-Ansichten",
    surfaceLabels: {
      calendar: "Kalender",
      analysis: "Last & PMC",
      coach: "KI-Coach",
      home: "Übersicht",
    },
    disciplines: {
      swim: "Schwimmen",
      bike: "Rad",
      run: "Laufen",
      total: "Gesamt",
    },
    anchorsLabel: "Kernwerte",
    zoomPreviewLabel: "Vollbild ansehen",
    closePreviewLabel: "Vorschau schließen",
    heroDestinationNote: "Nach dem Login erstellt der KI-Coach deinen Plan; dein Kalender ändert sich erst nach Bestätigung.",
  },
  fr: {
    jumpAria: "Sur cette page",
    jumpPhases: "Phases",
    jumpMethod: "Méthode",
    jumpFit: "Profil",
    jumpHowTo: "Démarrer",
    jumpAi: "Boucle IA",
    jumpFaq: "FAQ",
    phaseTablistAria: "Filtrer les phases d’entraînement",
    allPhasesLabel: "Toutes les phases",
    phaseTableCaption: "Vue d’ensemble des phases",
    colWeeks: "Semaines",
    colPhase: "Phase",
    colFocus: "Priorité",
    timelineTrackLabel: "Frise des phases",
    overlappingTrackNote: "Blocs chevauchants",
    selectedPhaseLabel: "Phase sélectionnée",
    productTabsAria: "Vues de l’application",
    surfaceLabels: {
      calendar: "Calendrier",
      analysis: "Charge & PMC",
      coach: "Coach IA",
      home: "Aperçu",
    },
    disciplines: {
      swim: "Natation",
      bike: "Vélo",
      run: "Course",
      total: "Total",
    },
    anchorsLabel: "Repères clés",
    zoomPreviewLabel: "Agrandir l’aperçu",
    closePreviewLabel: "Fermer l’aperçu",
    heroDestinationNote: "Après connexion, le Coach IA prépare vos séances ; votre calendrier ne change qu’après validation.",
  },
  es: {
    jumpAria: "En esta página",
    jumpPhases: "Fases",
    jumpMethod: "Método",
    jumpFit: "Perfil",
    jumpHowTo: "Cómo empezar",
    jumpAi: "Ajuste IA",
    jumpFaq: "FAQ",
    phaseTablistAria: "Filtrar fases de entrenamiento",
    allPhasesLabel: "Todas las fases",
    phaseTableCaption: "Resumen de fases",
    colWeeks: "Semanas",
    colPhase: "Fase",
    colFocus: "Enfoque",
    timelineTrackLabel: "Línea de fases",
    overlappingTrackNote: "Bloques superpuestos",
    selectedPhaseLabel: "Fase seleccionada",
    productTabsAria: "Vistas de la app",
    surfaceLabels: {
      calendar: "Calendario",
      analysis: "Carga y PMC",
      coach: "Entrenador IA",
      home: "Resumen",
    },
    disciplines: {
      swim: "Natación",
      bike: "Ciclismo",
      run: "Carrera",
      total: "Total",
    },
    anchorsLabel: "Referencias",
    zoomPreviewLabel: "Ampliar vista",
    closePreviewLabel: "Cerrar vista previa",
    heroDestinationNote: "Tras iniciar sesión, el Entrenador IA prepara tus sesiones y solo actualiza tu calendario si confirmas.",
  },
  "pt-BR": {
    jumpAria: "Nesta página",
    jumpPhases: "Fases",
    jumpMethod: "Método",
    jumpFit: "Para quem",
    jumpHowTo: "Como começar",
    jumpAi: "Ajuste IA",
    jumpFaq: "FAQ",
    phaseTablistAria: "Filtrar fases do treino",
    allPhasesLabel: "Todas as fases",
    phaseTableCaption: "Visão geral das fases",
    colWeeks: "Semanas",
    colPhase: "Fase",
    colFocus: "Foco",
    timelineTrackLabel: "Linha de fases",
    overlappingTrackNote: "Blocos sobrepostos",
    selectedPhaseLabel: "Fase selecionada",
    productTabsAria: "Telas do aplicativo",
    surfaceLabels: {
      calendar: "Calendário",
      analysis: "Carga e PMC",
      coach: "Treinador IA",
      home: "Visão geral",
    },
    disciplines: {
      swim: "Natação",
      bike: "Ciclismo",
      run: "Corrida",
      total: "Total",
    },
    anchorsLabel: "Âncoras",
    zoomPreviewLabel: "Ampliar visualização",
    closePreviewLabel: "Fechar visualização",
    heroDestinationNote: "Após entrar, o Treinador IA monta seus treinos e só atualiza o calendário quando você confirmar.",
  },
  it: {
    jumpAria: "In questa pagina",
    jumpPhases: "Fasi",
    jumpMethod: "Metodo",
    jumpFit: "Per chi",
    jumpHowTo: "Come iniziare",
    jumpAi: "Ciclo IA",
    jumpFaq: "FAQ",
    phaseTablistAria: "Filtra fasi di allenamento",
    allPhasesLabel: "Tutte le fasi",
    phaseTableCaption: "Panoramica delle fasi",
    colWeeks: "Settimane",
    colPhase: "Fase",
    colFocus: "Obiettivo",
    timelineTrackLabel: "Sequenza fasi",
    overlappingTrackNote: "Blocchi sovrapposti",
    selectedPhaseLabel: "Fase selezionata",
    productTabsAria: "Viste dell’app",
    surfaceLabels: {
      calendar: "Calendario",
      analysis: "Carico e PMC",
      coach: "Coach IA",
      home: "Panoramica",
    },
    disciplines: {
      swim: "Nuoto",
      bike: "Bici",
      run: "Corsa",
      total: "Totale",
    },
    anchorsLabel: "Riferimenti",
    zoomPreviewLabel: "Ingrandisci anteprima",
    closePreviewLabel: "Chiudi anteprima",
    heroDestinationNote: "Dopo l’accesso il Coach IA prepara le sedute e aggiorna il calendario solo dopo la tua conferma.",
  },
};

export function getSportProfile(slug: EndurancePlanHubSlug): SportProfile {
  return SPORT_PROFILES[slug];
}

export function getSurfaceAddress(surface: LocalizedProductSurface): string {
  return SURFACE_ADDRESSES[surface];
}

export function getHubUiMicroCopy(lang: string): HubUiMicroCopy {
  return MICRO_COPY_BY_LOCALE[lang] ?? MICRO_COPY_BY_LOCALE.en;
}

/**
 * Concise localized sport category label for the TopographicPageHero green pill badge.
 * Uses each page's existing localized `sport` field (adding the official 70.3 marker
 * when `sport` is generic Triathlon) instead of repeating disclaimer copy above the fold.
 */
export function getHeroBadgeLabel(page: EndurancePlanHub): string {
  if (
    page.slug === "ironman-70-3-training-plan" &&
    !page.sport.includes("70.3")
  ) {
    return `${page.sport} · 70.3`;
  }
  return page.sport;
}

/**
 * Protected natural-language CJK phrases for clean line-breaking on any viewport width
 * without altering the underlying H1 string or hardcoding breakpoints.
 */
const CJK_PROTECTED_PHRASE_RE =
  /(半程鐵人／70\.3\s*|半程铁人训练计划|半程鐵人訓練計畫|半程铁人|奥运铁三训练计划|奧運鐵三訓練計畫|奥运距离|奧運距離|铁人三项|鐵人三項|骑行训练计划|騎行訓練計畫|游泳训练计划|游泳訓練計畫|训练计划|訓練計畫|适合谁|適合誰|游泳課表|这份|這份|按每周能骑几天|依每週能騎幾天|按每周能游几天|依每週能游幾天|按你的能力|依你的能力|与每周时间|與每週時間|按每周时间|依每週時間|按三项基础|依三項基礎|按你的泳池天数|依泳池天數|与体能|與體能|与状态|與狀態|与负荷|與負荷|与\s*CSS\s*|與\s*CSS\s*|动态调整的|動態調整的|训练负荷|訓練負荷|负荷推进|負荷推進|共享同一份|应让三项|應讓三項|而不是一份|跟随负荷的|跟隨負荷的|應跟負荷走|应按\s*CSS\s*和|應按\s*CSS\s*和|应按|凍住的\s*PDF\s*課表|冻住的\s*PDF|凍住的\s*PDF|假课表|假計畫表|推进|推進|[A-Za-z0-9]+(?:[./-][A-Za-z0-9]+)*)(?:[，。、：；！？])?/gu;

/**
 * Segment Simplified and Traditional Chinese H1 strings into natural semantic phrase
 * chunks so narrow screens wrap between phrases (never mid-word like 训/练负荷 or 訓/練計畫).
 * Guarantees `chunks.join("") === title` so the H1 text content and SEO are untouched.
 */
export function segmentCjkHeroPhrases(
  title: string,
  lang: string,
): string[] | null {
  if (lang !== "zh" && lang !== "zh-hant") return null;

  const chunks: string[] = [];
  let cursor = 0;

  for (const match of title.matchAll(CJK_PROTECTED_PHRASE_RE)) {
    const start = match.index ?? 0;
    if (start > cursor) {
      chunks.push(title.slice(cursor, start));
    }
    chunks.push(match[0]);
    cursor = start + match[0].length;
  }

  if (cursor < title.length) {
    chunks.push(title.slice(cursor));
  }

  // Merge standalone punctuation or pure-space fragments into the preceding chunk.
  const merged: string[] = [];
  for (const part of chunks) {
    if (
      merged.length > 0 &&
      /^[\s，。、：；！？—-]+$/u.test(part)
    ) {
      merged[merged.length - 1] += part;
    } else if (part.length > 0) {
      merged.push(part);
    }
  }

  return merged.length > 1 ? merged : null;
}

/**
 * Detect author-facing editorial meta-instructions (e.g. "Do not publish invented daily
 * yardage tables on this page.") that should not appear as training advice to athletes.
 */
const AUTHOR_META_BULLET_RE =
  /^(?:Do not (?:prescribe|publish) invented daily|本页不(?:编造|公布)|不要在本页发布虚构|本頁不(?:編造|公布)|不要在本頁發布虛構|このページ(?:で日別|に(?:架空|作った))|Auf dieser Seite (?:gibt es keine|werden keine).*erfundene|Aucune grille quotidienne.*inventée|En esta página no (?:prescribimos|publicamos) tablas diarias|Não (?:prescrevemos|publicamos) tabelas inventadas|Questa pagina non (?:prescrive|pubblica) tabelle|이 페이지에서는 임의)/iu;

export function filterAthleteMethodItems(items: readonly string[]): string[] {
  const filtered = items.filter((item) => !AUTHOR_META_BULLET_RE.test(item.trim()));
  return filtered.length > 0 ? filtered : [...items];
}

/**
 * Parse a localized week-range label (e.g. "Weeks 1–4", "第 5–9 周", "10〜16週", "14–16주차")
 * into its truthful numeric start and end week. Returns null when no valid pair exists.
 */
export function parseWeekRange(label: string): WeekRange | null {
  const matches = label.match(/\d+/g);
  if (!matches || matches.length < 2) return null;
  const start = Number.parseInt(matches[0], 10);
  const end = Number.parseInt(matches[1], 10);
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 1 ||
    end < start
  ) {
    return null;
  }
  return { start, end };
}

export type ComputedPhaseTrack = {
  index: number;
  weeksLabel: string;
  title: string;
  description: string;
  range: WeekRange | null;
  leftPct: number;
  widthPct: number;
};

/**
 * Compute proportional bar geometry strictly from the real previewRows week labels.
 * Falls back cleanly to equal sequential segments if any label lacks parseable numbers.
 */
export function buildPhaseTracks(
  previewRows: ReadonlyArray<readonly [string, string, string]>,
): { totalWeeks: number; hasOverlaps: boolean; tracks: ComputedPhaseTrack[] } {
  if (previewRows.length === 0) {
    return { totalWeeks: 0, hasOverlaps: false, tracks: [] };
  }

  const parsed = previewRows.map(([weeksLabel, title, description], index) => ({
    index,
    weeksLabel,
    title,
    description,
    range: parseWeekRange(weeksLabel),
  }));

  const allParsed = parsed.every((item) => item.range !== null);
  if (!allParsed) {
    const segWidth = 100 / parsed.length;
    return {
      totalWeeks: parsed.length,
      hasOverlaps: false,
      tracks: parsed.map((item, idx) => ({
        ...item,
        leftPct: idx * segWidth,
        widthPct: segWidth,
      })),
    };
  }

  const totalWeeks = Math.max(
    ...parsed.map((item) => item.range!.end),
    1,
  );
  let hasOverlaps = false;
  for (let i = 1; i < parsed.length; i += 1) {
    if (parsed[i].range!.start <= parsed[i - 1].range!.end) {
      hasOverlaps = true;
      break;
    }
  }

  return {
    totalWeeks,
    hasOverlaps,
    tracks: parsed.map((item) => {
      const { start, end } = item.range!;
      const leftPct = ((start - 1) / totalWeeks) * 100;
      const widthPct = ((end - start + 1) / totalWeeks) * 100;
      return {
        ...item,
        leftPct: Math.max(0, Math.min(100, leftPct)),
        widthPct: Math.max(8, Math.min(100 - leftPct, widthPct)),
      };
    }),
  };
}

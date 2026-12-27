export type RetiredPlanSportKey =
  | "run"
  | "running"
  | "trail"
  | "cycling"
  | "bike"
  | "swim"
  | "swimming"
  | "strength"
  | "triathlon"
  | "walking"
  | "hiking";

export interface RetiredPlanCreateTranslator {
  (key: "withDetails", values: { details: string }): string;
  (key: "generic"): string;
  (key: `sports.${RetiredPlanSportKey}`): string;
}

interface RetiredPlanCreateCopy {
  withDetails: string;
  generic: string;
  sports: Record<RetiredPlanSportKey, string>;
}

const SPORT_ALIAS_TO_KEY: Record<string, RetiredPlanSportKey> = {
  run: "run",
  running: "running",
  trail: "trail",
  trail_running: "trail",
  trailrunning: "trail",
  cycling: "cycling",
  cycle: "cycling",
  bike: "bike",
  biking: "cycling",
  ride: "cycling",
  swim: "swim",
  swimming: "swimming",
  strength: "strength",
  strength_training: "strength",
  triathlon: "triathlon",
  tri: "triathlon",
  walk: "walking",
  walking: "walking",
  hike: "hiking",
  hiking: "hiking",
};

const RETIRED_PLAN_CREATE_COPY: Record<string, RetiredPlanCreateCopy> = {
  en: {
    withDetails:
      "Please help me plan workouts ({details}) for the rest of this week and next week in my training schedule.",
    generic:
      "Please help me plan workouts for the rest of this week and next week in my training schedule.",
    sports: {
      run: "Running",
      running: "Running",
      trail: "Trail running",
      cycling: "Cycling",
      bike: "Cycling",
      swim: "Swimming",
      swimming: "Swimming",
      strength: "Strength training",
      triathlon: "Triathlon",
      walking: "Walking",
      hiking: "Hiking",
    },
  },
  zh: {
    withDetails:
      "请帮我结合 {details} 目标，安排今天之后本周和下周的训练课程。",
    generic: "请帮我安排今天之后本周和下周的训练课程。",
    sports: {
      run: "跑步",
      running: "跑步",
      trail: "越野跑",
      cycling: "骑行",
      bike: "骑行",
      swim: "游泳",
      swimming: "游泳",
      strength: "力量训练",
      triathlon: "铁人三项",
      walking: "步行",
      hiking: "徒步",
    },
  },
  "zh-hant": {
    withDetails:
      "請幫我結合 {details} 目標，安排今天之後本週和下週的訓練課程。",
    generic: "請幫我安排今天之後本週和下週的訓練課程。",
    sports: {
      run: "跑步",
      running: "跑步",
      trail: "越野跑",
      cycling: "騎行",
      bike: "騎行",
      swim: "游泳",
      swimming: "游泳",
      strength: "肌力訓練",
      triathlon: "鐵人三項",
      walking: "步行",
      hiking: "健行",
    },
  },
  ja: {
    withDetails:
      "{details} の目標に合わせて、今日以降の今週残りと来週のトレーニングメニューを組んでください。",
    generic:
      "今日以降の今週残りと来週のトレーニングメニューを組んでください。",
    sports: {
      run: "ランニング",
      running: "ランニング",
      trail: "トレイルランニング",
      cycling: "サイクリング",
      bike: "サイクリング",
      swim: "水泳",
      swimming: "水泳",
      strength: "筋力トレーニング",
      triathlon: "トライアスロン",
      walking: "ウォーキング",
      hiking: "ハイキング",
    },
  },
  ko: {
    withDetails:
      "{details} 목표에 맞춰 오늘 이후 이번 주 남은 날과 다음 주 훈련 일정을 계획해 주세요.",
    generic:
      "오늘 이후 이번 주 남은 날과 다음 주 훈련 일정을 계획해 주세요.",
    sports: {
      run: "러닝",
      running: "러닝",
      trail: "트레일 러닝",
      cycling: "사이클링",
      bike: "사이클링",
      swim: "수영",
      swimming: "수영",
      strength: "근력 운동",
      triathlon: "트라이애슬론",
      walking: "걷기",
      hiking: "하이킹",
    },
  },
  de: {
    withDetails:
      "Bitte hilf mir, Trainingseinheiten ({details}) für den Rest dieser Woche und nächste Woche in meinem Trainingskalender zu planen.",
    generic:
      "Bitte hilf mir, Trainingseinheiten für den Rest dieser Woche und nächste Woche in meinem Trainingskalender zu planen.",
    sports: {
      run: "Laufen",
      running: "Laufen",
      trail: "Trailrunning",
      cycling: "Radfahren",
      bike: "Radfahren",
      swim: "Schwimmen",
      swimming: "Schwimmen",
      strength: "Krafttraining",
      triathlon: "Triathlon",
      walking: "Gehen",
      hiking: "Wandern",
    },
  },
  fr: {
    withDetails:
      "Aide-moi à planifier des séances ({details}) pour le reste de cette semaine et la semaine prochaine dans mon programme d’entraînement.",
    generic:
      "Aide-moi à planifier des séances pour le reste de cette semaine et la semaine prochaine dans mon programme d’entraînement.",
    sports: {
      run: "Course à pied",
      running: "Course à pied",
      trail: "Trail",
      cycling: "Cyclisme",
      bike: "Cyclisme",
      swim: "Natation",
      swimming: "Natation",
      strength: "Renforcement musculaire",
      triathlon: "Triathlon",
      walking: "Marche",
      hiking: "Randonnée",
    },
  },
  es: {
    withDetails:
      "Ayúdame a planificar entrenamientos ({details}) para el resto de esta semana y la próxima en mi calendario de entrenamiento.",
    generic:
      "Ayúdame a planificar entrenamientos para el resto de esta semana y la próxima en mi calendario de entrenamiento.",
    sports: {
      run: "Carrera",
      running: "Carrera",
      trail: "Trail running",
      cycling: "Ciclismo",
      bike: "Ciclismo",
      swim: "Natación",
      swimming: "Natación",
      strength: "Entrenamiento de fuerza",
      triathlon: "Triatlón",
      walking: "Caminata",
      hiking: "Senderismo",
    },
  },
  "pt-br": {
    withDetails:
      "Por favor, ajude-me a planejar treinos ({details}) para o restante desta semana e a próxima no meu calendário de treinos.",
    generic:
      "Por favor, ajude-me a planejar treinos para o restante desta semana e a próxima no meu calendário de treinos.",
    sports: {
      run: "Corrida",
      running: "Corrida",
      trail: "Corrida em trilha",
      cycling: "Ciclismo",
      bike: "Ciclismo",
      swim: "Natação",
      swimming: "Natação",
      strength: "Treino de força",
      triathlon: "Triatlo",
      walking: "Caminhada",
      hiking: "Trilha",
    },
  },
  it: {
    withDetails:
      "Aiutami a pianificare gli allenamenti ({details}) per il resto di questa settimana e la prossima nel mio calendario di allenamento.",
    generic:
      "Aiutami a pianificare gli allenamenti per il resto di questa settimana e la prossima nel mio calendario di allenamento.",
    sports: {
      run: "Corsa",
      running: "Corsa",
      trail: "Trail running",
      cycling: "Ciclismo",
      bike: "Ciclismo",
      swim: "Nuoto",
      swimming: "Nuoto",
      strength: "Allenamento di forza",
      triathlon: "Triathlon",
      walking: "Camminata",
      hiking: "Escursionismo",
    },
  },
};

export function normalizeRetiredPlanSportKey(
  rawSport?: string | null,
): RetiredPlanSportKey | null {
  const normalized = rawSport?.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!normalized) return null;
  return SPORT_ALIAS_TO_KEY[normalized] ?? null;
}

function resolveLocaleCopy(locale: string): RetiredPlanCreateCopy {
  const normalized = locale.trim().toLowerCase();
  if (
    normalized === "zh-hant" ||
    normalized.startsWith("zh-tw") ||
    normalized.startsWith("zh-hk")
  ) {
    return RETIRED_PLAN_CREATE_COPY["zh-hant"];
  }
  if (normalized === "pt-br" || normalized.startsWith("pt")) {
    return RETIRED_PLAN_CREATE_COPY["pt-br"];
  }
  const exact = RETIRED_PLAN_CREATE_COPY[normalized];
  if (exact) return exact;
  const base = normalized.split("-")[0];
  return RETIRED_PLAN_CREATE_COPY[base] ?? RETIRED_PLAN_CREATE_COPY.en;
}

export function buildRetiredPlanCreatePrompt(
  locale: string,
  params?: { sport?: string | null; distance?: string | null; goal?: string | null },
  t?: RetiredPlanCreateTranslator,
): string {
  const copy = resolveLocaleCopy(locale);
  const rawSport = params?.sport?.trim() ?? "";
  const sportKey = normalizeRetiredPlanSportKey(rawSport);
  const localizedSport = sportKey
    ? t
      ? t(`sports.${sportKey}`)
      : copy.sports[sportKey]
    : rawSport;
  const details = [localizedSport, params?.distance, params?.goal]
    .map((v) => v?.trim())
    .filter((v): v is string => Boolean(v));
  if (details.length > 0) {
    const joined = details.join(" / ");
    return t
      ? t("withDetails", { details: joined })
      : copy.withDetails.replace("{details}", joined);
  }
  return t ? t("generic") : copy.generic;
}

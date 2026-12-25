import type { McpClientId } from "@/lib/mcp-landing";

export type CyclingBenefitItem = {
  title: string;
  body: string;
};

export type CyclingMcpClientEntry = {
  id: McpClientId;
  name: string;
};

/**
 * Exact verified AI clients supported by `/features/mcp` (`MCP_CLIENTS` + `McpBrandIcons.tsx`),
 * ordered with DSH and WorkBuddy last as requested.
 */
export const CYCLING_MCP_WALL_CLIENTS: readonly CyclingMcpClientEntry[] = [
  { id: "gemini", name: "Gemini" },
  { id: "claude", name: "Claude" },
  { id: "chatgpt", name: "ChatGPT" },
  { id: "grok", name: "Grok" },
  { id: "codex", name: "Codex" },
  { id: "cursor", name: "Cursor" },
  { id: "vscode", name: "VS Code" },
  { id: "opencode", name: "OpenCode" },
  { id: "dsh", name: "DSH" },
  { id: "workbuddy", name: "WorkBuddy" },
] as const;

/** Staggered 3 / 4 / 3 composition for the right-side brand icon wall */
export const CYCLING_MCP_WALL_ROWS: readonly (readonly CyclingMcpClientEntry[])[] = [
  CYCLING_MCP_WALL_CLIENTS.slice(0, 3),
  CYCLING_MCP_WALL_CLIENTS.slice(3, 7),
  CYCLING_MCP_WALL_CLIENTS.slice(7, 10),
] as const;

export type CyclingMcpCopy = {
  badge: string;
  title: string;
  subtitle: string;
  question: string;
  answer: string;
  plannedLabel: string;
  actualLabel: string;
  compareAriaLabel: string;
  wallAriaLabel: string;
  wallLinkAriaPattern: string;
  connectCta: string;
};

const MCP_COPY_BY_LOCALE: Record<string, CyclingMcpCopy> = {
  zh: {
    badge: "MCP 连接",
    title: "用你常用的 AI，读懂真实骑行数据",
    subtitle: "连上你的骑行记录和本周课表，随时在习惯的 AI 里聊训练安排。",
    question: "今天跟团骑猛了，明天还练爬坡吗？",
    answer: "明天改轻松骑吧，给周六的 100 km 长骑留点力。",
    plannedLabel: "原计划 · 轻松骑",
    actualLabel: "周三团骑 · 高强度",
    compareAriaLabel: "原计划轻松骑与周三高强度团骑的骑行强度对比",
    wallAriaLabel: "支持连接的 AI 客户端",
    wallLinkAriaPattern: "查看 {name} 的 MCP 连接方式",
    connectCta: "查看 MCP 连接方式",
  },
  "zh-hant": {
    badge: "MCP 連線",
    title: "用你常用的 AI，讀懂真實騎行資料",
    subtitle: "連上你的騎行紀錄與本週課表，隨時在習慣的 AI 裡聊訓練安排。",
    question: "今天跟團騎猛了，明天還練爬坡嗎？",
    answer: "明天改輕鬆騎吧，給週六的 100 km 長騎留點力。",
    plannedLabel: "原計畫 · 輕鬆騎",
    actualLabel: "週三團騎 · 高強度",
    compareAriaLabel: "原計畫輕鬆騎與週三高強度團騎的騎行強度對比",
    wallAriaLabel: "支援連線的 AI 用戶端",
    wallLinkAriaPattern: "查看 {name} 的 MCP 連線方式",
    connectCta: "查看 MCP 連線方式",
  },
  en: {
    badge: "MCP connection",
    title: "Let your own AI read your real rides",
    subtitle: "Connect your recent rides and calendar to talk through your week in the AI you already use.",
    question: "Today’s group ride went hard—still climb tomorrow?",
    answer: "Swap tomorrow to an easy spin and save your legs for Saturday’s 100 km ride.",
    plannedLabel: "Planned · Easy",
    actualLabel: "Wed group · Hard",
    compareAriaLabel: "Intensity comparison between planned easy ride and hard Wednesday group ride",
    wallAriaLabel: "Supported AI clients",
    wallLinkAriaPattern: "See how to connect {name} via MCP",
    connectCta: "See how to connect MCP",
  },
  ja: {
    badge: "MCP 連携",
    title: "いつもの AI で、自分のライド記録を読み解く",
    subtitle: "最近のライドと今週の予定をつなぎ、普段使う AI で練習の組み替えを相談できます。",
    question: "今日のグループ走で踏みすぎたけど、明日も登坂をやるべき？",
    answer: "明日は軽い回復走にして、土曜の 100 km ロングへ脚を残すのがおすすめです。",
    plannedLabel: "予定 · 軽め",
    actualLabel: "水曜グループ · 高強度",
    compareAriaLabel: "予定の軽めライドと水曜グループ高強度ライドの強度比較",
    wallAriaLabel: "対応 AI クライアント",
    wallLinkAriaPattern: "{name} の MCP 接続方法を見る",
    connectCta: "MCP の接続方法を見る",
  },
  ko: {
    badge: "MCP 연결",
    title: "자주 쓰는 AI로 내 라이딩 기록 바로 읽기",
    subtitle: "최근 라이딩과 이번 주 일정을 연결해 평소 쓰는 AI와 편하게 상의하세요.",
    question: "오늘 그룹 라이딩이 꽤 빡셌는데 내일도 업힐 탈까?",
    answer: "내일은 가볍게 회복 라이딩으로 돌리고 토요일 100 km 장거리에 힘을 아껴 두세요.",
    plannedLabel: "원래 계획 · 가볍게",
    actualLabel: "수요일 그룹 · 고강도",
    compareAriaLabel: "원래 가벼운 라이딩 계획과 수요일 고강도 그룹 라이딩 강도 비교",
    wallAriaLabel: "지원 AI 클라이언트",
    wallLinkAriaPattern: "{name} MCP 연결 방법 보기",
    connectCta: "MCP 연결 방법 보기",
  },
  de: {
    badge: "MCP-Verbindung",
    title: "Lass deine eigene KI deine Fahrten verstehen",
    subtitle: "Verbinde deine Fahrten und deinen Kalender, um deine Woche direkt in deiner KI zu besprechen.",
    question: "Die Gruppenfahrt war heute sehr hart — morgen trotzdem Bergtempo?",
    answer: "Roll morgen lieber locker aus und spar dir die Beine für die 100 km am Samstag.",
    plannedLabel: "Geplant · Locker",
    actualLabel: "Mi-Gruppe · Hart",
    compareAriaLabel: "Intensitätsvergleich zwischen geplanter lockerer Fahrt und harter Mittwochsrunde",
    wallAriaLabel: "Unterstützte KI-Clients",
    wallLinkAriaPattern: "MCP-Verbindung für {name} ansehen",
    connectCta: "MCP-Verbindung ansehen",
  },
  fr: {
    badge: "Connexion MCP",
    title: "Laissez votre IA lire vos vraies sorties",
    subtitle: "Reliez vos sorties récentes et votre calendrier pour ajuster votre semaine dans votre IA habituelle.",
    question: "La sortie en groupe a été dure aujourd’hui : je garde la côte demain ?",
    answer: "Passez plutôt sur une sortie souple demain pour garder des jambes pour les 100 km samedi.",
    plannedLabel: "Prévu · Souple",
    actualLabel: "Groupe mer. · Dur",
    compareAriaLabel: "Comparaison d’intensité entre la sortie souple prévue et la sortie de groupe du mercredi",
    wallAriaLabel: "Clients IA compatibles",
    wallLinkAriaPattern: "Voir la connexion MCP pour {name}",
    connectCta: "Voir comment connecter MCP",
  },
  es: {
    badge: "Conexión MCP",
    title: "Deja que tu IA lea tus salidas reales",
    subtitle: "Conecta tus salidas y tu calendario para ajustar tu semana desde la IA que ya usas.",
    question: "Hoy la salida en grupeta fue muy dura, ¿mantengo las subidas mañana?",
    answer: "Mejor rueda suave mañana y guarda piernas para el fondo de 100 km del sábado.",
    plannedLabel: "Previsto · Suave",
    actualLabel: "Grupeta mié. · Duro",
    compareAriaLabel: "Comparativa de intensidad entre el rodaje suave previsto y la salida en grupeta del miércoles",
    wallAriaLabel: "Clientes de IA compatibles",
    wallLinkAriaPattern: "Ver cómo conectar {name} con MCP",
    connectCta: "Ver cómo conectar MCP",
  },
  "pt-BR": {
    badge: "Conexão MCP",
    title: "Deixe sua IA ler seus pedais reais",
    subtitle: "Conecte seus pedais e seu calendário para planejar a semana na IA que você já usa.",
    question: "O pedal em grupo hoje foi bem forte — ainda faço subida amanhã?",
    answer: "Melhor girar leve amanhã e poupar as pernas para o longão de 100 km no sábado.",
    plannedLabel: "Previsto · Leve",
    actualLabel: "Grupo qua. · Forte",
    compareAriaLabel: "Comparação de intensidade entre o giro leve previsto e o pedal forte em grupo de quarta",
    wallAriaLabel: "Clientes de IA compatíveis",
    wallLinkAriaPattern: "Ver como conectar {name} via MCP",
    connectCta: "Ver como conectar o MCP",
  },
  it: {
    badge: "Connessione MCP",
    title: "Fai leggere le tue uscite reali alla tua IA",
    subtitle: "Collega uscite recenti e calendario per organizzare la settimana nell’IA che usi già.",
    question: "L’uscita in gruppo di oggi è stata dura: tengo la salita domani?",
    answer: "Meglio scaricare agile domani e tenere gambe fresche per i 100 km di sabato.",
    plannedLabel: "Previsto · Facile",
    actualLabel: "Gruppo mer. · Duro",
    compareAriaLabel: "Confronto di intensità tra l’uscita facile prevista e l’uscita intensa di gruppo del mercoledì",
    wallAriaLabel: "Client IA supportati",
    wallLinkAriaPattern: "Scopri come collegare {name} via MCP",
    connectCta: "Scopri come collegare MCP",
  },
};

const BENEFITS_BY_LOCALE: Record<
  string,
  readonly [CyclingBenefitItem, CyclingBenefitItem, CyclingBenefitItem]
> = {
  zh: [
    {
      title: "一周三练，备战百公里",
      body: "教练按你能骑的三天，排好间歇、轻松骑和周末长骑。",
    },
    {
      title: "团骑也算训练",
      body: "周三跟车骑猛了，教练就建议把周四的爬坡换成轻松骑。",
    },
    {
      title: "加班不耽误长骑",
      body: "周四加班，教练把节奏训练并进周六的长骑。",
    },
  ],
  "zh-hant": [
    {
      title: "一週三練，備戰百公里",
      body: "教練依你能騎的三天，排好間歇、輕鬆騎與週末長騎。",
    },
    {
      title: "團騎也算訓練",
      body: "週三跟車騎猛了，教練就建議把週四的爬坡換成輕鬆騎。",
    },
    {
      title: "加班不耽誤長騎",
      body: "週四加班，教練把節奏訓練併進週六的長騎。",
    },
  ],
  en: [
    {
      title: "Three rides a week, ready for 100 km",
      body: "Your coach maps intervals, easy spins, and the weekend long ride onto the three days you can actually ride.",
    },
    {
      title: "Group rides count too",
      body: "Push harder on Wednesday’s group ride, and your coach suggests swapping Thursday’s climb for an easy spin.",
    },
    {
      title: "Busy weekdays, protected long rides",
      body: "Stuck late at work on Thursday? Your coach folds steady tempo blocks into Saturday’s long ride instead.",
    },
  ],
  ja: [
    {
      title: "週3ライドで100 kmを目指す",
      body: "乗れる3日間に合わせて、インターバル・回復走・週末ロングを無理なく配置します。",
    },
    {
      title: "グループライドも練習に反映",
      body: "水曜のグループ走で踏みすぎたら、木曜の登坂を軽い回復走へ変える提案が届きます。",
    },
    {
      title: "残業の週でも週末ロングを守る",
      body: "木曜に残業が入っても、テンポ走を土曜のロングライドへ組み込んで土台を守ります。",
    },
  ],
  ko: [
    {
      title: "주 3회 라이딩으로 100 km 준비",
      body: "탈 수 있는 사흘에 맞춰 인터벌, 가벼운 라이딩, 주말 장거리를 깔끔하게 배치합니다.",
    },
    {
      title: "그룹 라이딩도 훈련으로 반영",
      body: "수요일 그룹 라이딩에서 힘을 많이 썼다면 목요일 업힐을 회복 라이딩으로 바꾸자고 제안합니다.",
    },
    {
      title: "야근해도 주말 장거리는 지킵니다",
      body: "목요일에 야근이 생기면 템포 구간을 토요일 장거리 라이딩에 녹여 핵심 훈련을 지켜냅니다.",
    },
  ],
  de: [
    {
      title: "Drei Fahrten pro Woche, fit für 100 km",
      body: "Dein Coach legt Intervalle, lockeres Rollen und die lange Wochenendfahrt genau auf deine drei freien Tage.",
    },
    {
      title: "Auch die Gruppenausfahrt zählt",
      body: "War die Mittwochsrunde richtig hart, schlägt dein Coach für Donnerstag statt Bergtempo lockeres Rollen vor.",
    },
    {
      title: "Überstunden kosten nicht die Langfahrt",
      body: "Kommt Donnerstag Arbeit dazwischen, baut dein Coach die Tempo-Blöcke einfach in die Samstagsfahrt ein.",
    },
  ],
  fr: [
    {
      title: "Trois sorties par semaine pour 100 km",
      body: "Votre coach place fractionné, sortie souple et sortie longue sur les trois jours où vous roulez vraiment.",
    },
    {
      title: "Les sorties de groupe comptent aussi",
      body: "Mercredi trop appuyé en peloton ? Le coach propose de remplacer la côte de jeudi par une récupération souple.",
    },
    {
      title: "Semaine chargée, sortie longue préservée",
      body: "Retenu au bureau jeudi ? Le coach glisse les blocs tempo dans votre sortie longue du samedi.",
    },
  ],
  es: [
    {
      title: "Tres salidas a la semana hacia tus 100 km",
      body: "El coach reparte series, rodaje suave y fondo de fin de semana en los tres días que puedes pedalear.",
    },
    {
      title: "La salida en grupeta también cuenta",
      body: "Si el miércoles apretaste en grupeta, el coach propone cambiar las subidas del jueves por rodaje suave.",
    },
    {
      title: "El trabajo no arruina tu fondo largo",
      body: "Si trabajas tarde el jueves, el coach integra el bloque de tempo dentro de tu fondo del sábado.",
    },
  ],
  "pt-BR": [
    {
      title: "Três pedais por semana rumo aos 100 km",
      body: "O treinador distribui intervalado, giro leve e longão nos três dias em que você realmente pedala.",
    },
    {
      title: "Pedal em grupo também conta",
      body: "Forçou no pelotão de quarta? O treinador sugere trocar a subida de quinta por um giro regenerativo.",
    },
    {
      title: "Semana corrida sem perder o longão",
      body: "Ficou até tarde no trabalho na quinta? O treinador encaixa o bloco de tempo no longão de sábado.",
    },
  ],
  it: [
    {
      title: "Tre uscite a settimana per preparare 100 km",
      body: "Il coach distribuisce ripetute, scarico e lungo del weekend nei tre giorni in cui puoi pedalare.",
    },
    {
      title: "Anche l’uscita di gruppo fa allenamento",
      body: "Mercoledì hai spinto forte in gruppo? Il coach propone di trasformare la salita di giovedì in scarico agile.",
    },
    {
      title: "Imprevisti al lavoro, lungo salvo",
      body: "Straordinari giovedì sera? Il coach inserisce i tratti a ritmo medio direttamente nel lungo di sabato.",
    },
  ],
};

export function getCyclingMcpCopy(lang: string): CyclingMcpCopy {
  return MCP_COPY_BY_LOCALE[lang] ?? MCP_COPY_BY_LOCALE.en;
}

export function getCyclingBenefits(
  lang: string,
): readonly [CyclingBenefitItem, CyclingBenefitItem, CyclingBenefitItem] {
  return BENEFITS_BY_LOCALE[lang] ?? BENEFITS_BY_LOCALE.en;
}

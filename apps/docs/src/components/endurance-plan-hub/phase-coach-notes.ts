import type { EndurancePlanHubSlug } from "@/lib/endurance-plan-hubs";

export type PhaseCoachAdjustment = {
  trigger: string;
  suggestion: string;
};

export type PhaseTimelineCopy = {
  coachNoteLabel: string;
  expandAllLabel: string;
  collapseAllLabel: string;
  resetLabel: string;
  hintSequential: string;
  hintOverlapping: string;
  confirmCue: string;
  notes: readonly PhaseCoachAdjustment[];
};

type TimelineChrome = Omit<PhaseTimelineCopy, "notes">;

const CHROME_BY_LOCALE: Record<string, TimelineChrome> = {
  en: {
    coachNoteLabel: "Coach adjustment example",
    expandAllLabel: "Expand all phases",
    collapseAllLabel: "Focus single phase",
    resetLabel: "Reset",
    hintSequential: "Select any phase to inspect how the coach suggests adjustments",
    hintOverlapping: "Overlapping blocks · Select any phase to see coach adjustments",
    confirmCue: "Proposed in app, updated only after you confirm.",
  },
  zh: {
    coachNoteLabel: "教练调整示例",
    expandAllLabel: "展开全部调整",
    collapseAllLabel: "只看当前阶段",
    resetLabel: "还原",
    hintSequential: "点选任意阶段，查看教练在该阶段如何提出调课建议",
    hintOverlapping: "阶段重叠推进 · 点选任意阶段查看教练调整建议",
    confirmCue: "应用内提出建议，经你确认后才会更新日历。",
  },
  "zh-hant": {
    coachNoteLabel: "教練調整範例",
    expandAllLabel: "展開全部調整",
    collapseAllLabel: "只看目前階段",
    resetLabel: "還原",
    hintSequential: "點選任意階段，檢視教練在該階段如何提出調課建議",
    hintOverlapping: "階段重疊推進 · 點選任意階段檢視教練調整建議",
    confirmCue: "應用程式內提出建議，經你確認後才會更新日曆。",
  },
  ja: {
    coachNoteLabel: "コーチ調整の例",
    expandAllLabel: "すべて展開",
    collapseAllLabel: "1フェーズ表示",
    resetLabel: "リセット",
    hintSequential: "各フェーズをタップして、変化に応じたコーチ提案を確認",
    hintOverlapping: "並行フェーズ構成 · 各フェーズでコーチ調整例を確認",
    confirmCue: "アプリで提案され、確認後にのみカレンダーへ反映されます。",
  },
  ko: {
    coachNoteLabel: "코치 조정 예시",
    expandAllLabel: "전체 펼치기",
    collapseAllLabel: "한 단계만 보기",
    resetLabel: "초기화",
    hintSequential: "단계를 선택하면 코치의 조정 제안을 바로 확인할 수 있습니다",
    hintOverlapping: "중첩 진행 구성 · 단계별 코치 조정 예시 확인",
    confirmCue: "앱에서 제안되며 확인한 뒤에만 캘린더에 반영됩니다.",
  },
  de: {
    coachNoteLabel: "Coach-Anpassung",
    expandAllLabel: "Alle öffnen",
    collapseAllLabel: "Einzelansicht",
    resetLabel: "Zurücksetzen",
    hintSequential: "Phase wählen, um ein konkretes Anpassungsbeispiel zu sehen",
    hintOverlapping: "Überlappende Blöcke · Phase wählen für Coach-Beispiele",
    confirmCue: "Vorschlag in der App – Änderung erst nach Bestätigung.",
  },
  fr: {
    coachNoteLabel: "Exemple d’ajustement",
    expandAllLabel: "Tout développer",
    collapseAllLabel: "Vue focalisée",
    resetLabel: "Réinitialiser",
    hintSequential: "Sélectionnez une phase pour voir l’ajustement proposé",
    hintOverlapping: "Blocs chevauchants · Sélectionnez une phase pour voir l’exemple",
    confirmCue: "Proposé dans l’app, appliqué uniquement après confirmation.",
  },
  es: {
    coachNoteLabel: "Ejemplo de ajuste",
    expandAllLabel: "Ver todas",
    collapseAllLabel: "Ver una fase",
    resetLabel: "Restablecer",
    hintSequential: "Elige una fase para ver cómo propone ajustar el coach",
    hintOverlapping: "Bloques superpuestos · Elige una fase para ver el ajuste",
    confirmCue: "Propuesto en la app; solo se actualiza al confirmar.",
  },
  "pt-BR": {
    coachNoteLabel: "Exemplo de ajuste",
    expandAllLabel: "Expandir todas",
    collapseAllLabel: "Focar uma fase",
    resetLabel: "Redefinir",
    hintSequential: "Selecione uma fase para ver como o treinador sugere ajustes",
    hintOverlapping: "Blocos sobrepostos · Selecione uma fase para ver o ajuste",
    confirmCue: "Proposto no app e aplicado somente após sua confirmação.",
  },
  it: {
    coachNoteLabel: "Esempio di aggiustamento",
    expandAllLabel: "Espandi tutte",
    collapseAllLabel: "Una fase alla volta",
    resetLabel: "Ripristina",
    hintSequential: "Seleziona una fase per vedere cosa propone il coach",
    hintOverlapping: "Blocchi sovrapposti · Seleziona una fase per l’esempio",
    confirmCue: "Proposto nell’app e applicato solo dopo tua conferma.",
  },
};

const NOTES_ZH: Record<EndurancePlanHubSlug, readonly PhaseCoachAdjustment[]> = {
  "cycling-training-plan": [
    {
      trigger: "恢复训练初期疲劳偏高",
      suggestion: "推迟高强度测试，先把耐力骑拉稳，保留每周核心长骑。",
    },
    {
      trigger: "周中多骑一场团骑或 TSB 持续偏低",
      suggestion: "把下一堂甜区/阈值课改为轻松恢复骑，优先保住周末耐力长骑。",
    },
    {
      trigger: "赛前长骑比预期更消耗体力",
      suggestion: "缩减周中爬坡节奏量，保留周末接近赛事强度的核心长骑。",
    },
    {
      trigger: "赛前最后一周双腿紧绷",
      suggestion: "进一步缩短总骑行时长，仅保留短时神经肌肉唤醒，让状态回升。",
    },
  ],
  "ironman-70-3-training-plan": [
    {
      trigger: "三项刚开始叠加时下肢酸痛",
      suggestion: "先收减跑步冲击量，保留低冲击的连续游泳与稳态骑行。",
    },
    {
      trigger: "周六 90 km 长骑消耗高于预期",
      suggestion: "把周日耐力长跑改短改轻松，保留周中游泳与室内稳态骑行。",
    },
    {
      trigger: "赛前长骑配砖式跑后总负荷偏高",
      suggestion: "撤掉周中次要强度，保留周末补给演练与节奏衔接。",
    },
    {
      trigger: "赛前最后一周疲劳尚未回落",
      suggestion: "缩短长距离时长，只保留短促比赛节奏唤醒，让 TSB 回升。",
    },
  ],
  "olympic-triathlon-training-plan": [
    {
      trigger: "工作日忙、下水次数不足",
      suggestion: "去掉次要填充课，优先保住每周基础水感与稳态骑跑。",
    },
    {
      trigger: "骑行加量后跑步疲劳抬头",
      suggestion: "下调周中速度跑强度，保留周末骑跑衔接课。",
    },
    {
      trigger: "周中加班缺练一堂强度课",
      suggestion: "不把三项强度硬塞进周末，保住周六紧凑骑跑砖式，周日改轻松跑。",
    },
    {
      trigger: "赛前一周睡眠或精力偏紧",
      suggestion: "削减耐力总时长，仅保留短时转换练习与轻快唤醒。",
    },
  ],
  "swim-training-plan": [
    {
      trigger: "连续游后肩部发紧",
      suggestion: "拆短连续游段落并增加间歇休息，保住稳定划水动作。",
    },
    {
      trigger: "本周可下水天数缩减为 2 天",
      suggestion: "把关键技术分解并入热身，不靠单次猛堆距离凑周量。",
    },
    {
      trigger: "上一次 CSS 阈值主项完成吃力",
      suggestion: "保持目标配速质量但减少重复组数，保留下一堂有氧恢复游。",
    },
    {
      trigger: "赛前一周体能偏紧",
      suggestion: "明显减掉总距离，只保留短距离配速体感与出发节奏。",
    },
  ],
};

const NOTES_ZH_HANT: Record<EndurancePlanHubSlug, readonly PhaseCoachAdjustment[]> = {
  "cycling-training-plan": [
    {
      trigger: "恢復訓練初期疲勞偏高",
      suggestion: "延後高強度測試，先把耐力騎穩住，保留每週核心長騎。",
    },
    {
      trigger: "週中多騎一場團騎或 TSB 持續偏低",
      suggestion: "把下一堂甜區／閾值課改為輕鬆恢復騎，優先保住週末耐力長騎。",
    },
    {
      trigger: "賽前長騎比預期更耗體力",
      suggestion: "縮減週中爬坡節奏量，保留週末接近賽事強度的核心長騎。",
    },
    {
      trigger: "賽前最後一週雙腿緊繃",
      suggestion: "進一步縮短總騎行時長，僅保留短時神經肌肉喚醒，讓狀態回升。",
    },
  ],
  "ironman-70-3-training-plan": [
    {
      trigger: "三項剛開始疊加時下肢痠痛",
      suggestion: "先收減跑步衝擊量，保留低衝擊的連續游泳與穩態騎行。",
    },
    {
      trigger: "週六 90 km 長騎消耗高於預期",
      suggestion: "把週日耐力長跑改短改輕鬆，保留週中游泳與室內穩態騎行。",
    },
    {
      trigger: "賽前長騎配磚式跑後總負荷偏高",
      suggestion: "撤掉週中次要強度，保留週末補給演練與節奏銜接。",
    },
    {
      trigger: "賽前最後一週疲勞尚未回落",
      suggestion: "縮短長距離時長，只保留短促比賽節奏喚醒，讓 TSB 回升。",
    },
  ],
  "olympic-triathlon-training-plan": [
    {
      trigger: "平日忙碌、下水次數不足",
      suggestion: "去掉次要填充課，優先保住每週基礎水感與穩態騎跑。",
    },
    {
      trigger: "騎行加量後跑步疲勞抬頭",
      suggestion: "下調週中速度跑強度，保留週末騎跑銜接課。",
    },
    {
      trigger: "週中加班缺練一堂強度課",
      suggestion: "不把三項強度硬塞進週末，保住週六緊湊騎跑磚式，週日改輕鬆跑。",
    },
    {
      trigger: "賽前一週睡眠或精力偏緊",
      suggestion: "削減耐力總時長，僅保留短時轉換練習與輕快喚醒。",
    },
  ],
  "swim-training-plan": [
    {
      trigger: "連續游後肩部發緊",
      suggestion: "拆短連續游段落並增加間歇休息，保住穩定划水動作。",
    },
    {
      trigger: "本週可下水天數縮減為 2 天",
      suggestion: "把關鍵技術分解併入熱身，不靠單次硬堆距離湊週量。",
    },
    {
      trigger: "上一次 CSS 閾值主項完成吃力",
      suggestion: "維持目標配速品質但減少重複組數，保留下一堂有氧恢復游。",
    },
    {
      trigger: "賽前一週體能偏緊",
      suggestion: "明顯減掉總距離，只保留短距離配速體感與出發節奏。",
    },
  ],
};

const NOTES_EN: Record<EndurancePlanHubSlug, readonly PhaseCoachAdjustment[]> = {
  "cycling-training-plan": [
    {
      trigger: "Early fatigue rises while rebuilding",
      suggestion: "Delay hard testing, keep rides steady aerobic, and protect one weekend endurance ride.",
    },
    {
      trigger: "Extra group ride or TSB stays low",
      suggestion: "Swap the next sweet-spot or threshold ride to an easy spin while keeping the weekend long ride.",
    },
    {
      trigger: "Long event rehearsal runs heavier than planned",
      suggestion: "Trim mid-week climbing tempo so weekend race-specific durability stays intact.",
    },
    {
      trigger: "Legs feel flat in race week",
      suggestion: "Cut total duration further and keep only short neuromuscular openers so freshness rebounds.",
    },
  ],
  "ironman-70-3-training-plan": [
    {
      trigger: "Lower-leg soreness as three sports stack",
      suggestion: "Trim run impact first while preserving low-impact swimming and steady indoor riding.",
    },
    {
      trigger: "Saturday 90 km ride costs more than planned",
      suggestion: "Shorten Sunday’s long run to easy aerobic running while keeping mid-week swim and bike steady.",
    },
    {
      trigger: "Combined load spikes after peak bricks",
      suggestion: "Drop secondary mid-week intensity so weekend fueling and bike-to-run work stay sharp.",
    },
    {
      trigger: "Fatigue lingers before race day",
      suggestion: "Shorten long sessions and keep brief race-rhythm openers so TSB climbs cleanly.",
    },
  ],
  "olympic-triathlon-training-plan": [
    {
      trigger: "Busy workweek cuts pool time",
      suggestion: "Drop filler volume and protect two clean aerobic swims alongside steady bike-run base.",
    },
    {
      trigger: "Run fatigue rises after adding bike work",
      suggestion: "Dial down mid-week speed work while keeping the weekend bike-to-run brick intact.",
    },
    {
      trigger: "Weekday overtime cancels a key session",
      suggestion: "Avoid cramming everything into two days—keep Saturday’s compact brick and make Sunday easy.",
    },
    {
      trigger: "Sleep or energy dips in race week",
      suggestion: "Cut aerobic duration and keep only short transition openers to arrive fresh.",
    },
  ],
  "swim-training-plan": [
    {
      trigger: "Shoulders tighten after continuous swims",
      suggestion: "Break continuous swims into shorter repeats with easy rest to preserve stroke mechanics.",
    },
    {
      trigger: "Pool access drops to 2 days",
      suggestion: "Fold essential drills into the warm-up instead of cramming missed yardage into one swim.",
    },
    {
      trigger: "CSS main set feels harder than normal",
      suggestion: "Keep pace quality clean with fewer reps and preserve the next easy recovery swim.",
    },
    {
      trigger: "Energy feels tight in taper week",
      suggestion: "Drop overall yardage and keep brief race-pace feel sets plus relaxed starts.",
    },
  ],
};

const NOTES_JA: Record<EndurancePlanHubSlug, readonly PhaseCoachAdjustment[]> = {
  "cycling-training-plan": [
    { trigger: "立ち上げ期に疲労が残りやすい", suggestion: "強度テストを先送りし、有酸素走で土台を整えながら週末ロングを守ります。" },
    { trigger: "予定外の強度走や TSB 低下が続く", suggestion: "次のスイートスポット／閾値走を回復走へ下げ、週末の持久走を優先します。" },
    { trigger: "実戦ロングの消耗が想定以上", suggestion: "平日の登坂テンポを短くし、週末の大会強度ロングを守ります。" },
    { trigger: "レース週に脚の重さが残る", suggestion: "全体時間をさらに削り、短い刺激入れだけでフレッシュさを戻します。" },
  ],
  "ironman-70-3-training-plan": [
    { trigger: "3種目の立ち上げで脚に張りが出る", suggestion: "まずランの衝撃量を抑え、低衝撃のスイムと一定強度バイクを維持します。" },
    { trigger: "土曜 90 km バイクが想定より重い", suggestion: "日曜のロング走を短いイージーランへ調整し、平日のスイム・バイクを守ります。" },
    { trigger: "強化期のブリック後に合算負荷が上昇", suggestion: "平日の副次的な強度を外し、週末の補給確認と移行練を優先します。" },
    { trigger: "大会直前に疲労が抜けきらない", suggestion: "ロング時間を削り、短いレースペース刺激だけで TSB を回復させます。" },
  ],
  "olympic-triathlon-training-plan": [
    { trigger: "平日の仕事でスイム回数が減る", suggestion: "補助的な量を省き、基礎の水感スイムと安定したバイク・ランを優先します。" },
    { trigger: "バイク強化でラン疲労が増える", suggestion: "平日のスピードランを抑え、週末のバイク→ラン移行練を維持します。" },
    { trigger: "残業で平日1本を欠席", suggestion: "週末に詰め込まず、土曜の短いブリックを残して日曜をイージーへ変更します。" },
    { trigger: "大会週に睡眠や余力が不足", suggestion: "有酸素時間を削り、短い切替確認と軽い刺激だけで整えます。" },
  ],
  "swim-training-plan": [
    { trigger: "連続泳のあと肩に張りが出る", suggestion: "長めの連続泳を短い本数に分け、フォームを崩さず有酸素を保ちます。" },
    { trigger: "今週のプール可能日が2日のみ", suggestion: "主要ドリルをアップに統合し、1回で距離を詰め込みすぎません。" },
    { trigger: "CSS メインセットが普段より重い", suggestion: "ペースの質を保ったまま本数を減らし、次回の回復泳を守ります。" },
    { trigger: "調整週に疲労感が残る", suggestion: "総距離をしっかり落とし、短いペース感覚の確認だけに絞ります。" },
  ],
};

const NOTES_KO: Record<EndurancePlanHubSlug, readonly PhaseCoachAdjustment[]> = {
  "cycling-training-plan": [
    { trigger: "초반 회복기에 피로가 빠르게 쌓임", suggestion: "강도 테스트를 미루고 안정적 유산소로 기초를 다지며 주말 장거리를 지킵니다." },
    { trigger: "주중 추가 고강도나 TSB 하락 지속", suggestion: "다음 스위트스팟·역치 세션을 가벼운 회복 라이딩으로 낮추고 주말 장거리를 보호합니다." },
    { trigger: "실전 장거리 라이딩 소모가 큼", suggestion: "평일 업힐 템포 양을 줄이고 주말 실전 장거리 품질을 유지합니다." },
    { trigger: "대회 주간에 다리가 무거움", suggestion: "총 시간을 더 줄이고 짧은 신경근 자극만 남겨 컨디션을 끌어올립니다." },
  ],
  "ironman-70-3-training-plan": [
    { trigger: "세 종목 초기 병행 중 하체 근육통", suggestion: "러닝 충격량부터 줄이고 저충격 수영과 실내 유산소 사이클을 유지합니다." },
    { trigger: "토요일 90 km 사이클이 예상보다 무거움", suggestion: "일요일 장거리 런을 짧고 가벼운 런으로 바꾸고 주중 수영·사이클 흐름을 지킵니다." },
    { trigger: "피크 브릭 후 통합 부하 상승", suggestion: "주중 보조 강도를 덜어내고 주말 보급 점검과 전환 리듬을 지킵니다." },
    { trigger: "대회 직전 피로가 덜 풀림", suggestion: "장거리 시간을 줄이고 짧은 레이스 페이스 감각만 유지해 TSB를 회복시킵니다." },
  ],
  "olympic-triathlon-training-plan": [
    { trigger: "바쁜 평일로 수영 빈도 감소", suggestion: "보조 훈련을 줄이고 기본 물감 수영과 안정적 바이크·런을 우선 지킵니다." },
    { trigger: "사이클 증량 후 러닝 피로 상승", suggestion: "평일 스피드 런 강도를 낮추고 주말 바이크-런 전환 훈련을 유지합니다." },
    { trigger: "평일 야근으로 핵심 세션 1회 결근", suggestion: "주말에 몰아넣지 않고 토요일 컴팩트 브릭을 유지한 채 일요일을 이지 런으로 바꿉니다." },
    { trigger: "대회 주간 수면·컨디션 저하", suggestion: "유산소 시간을 줄이고 짧은 전환 감각과 가벼운 가속만 남깁니다." },
  ],
  "swim-training-plan": [
    { trigger: "연속 수영 후 어깨 뻐근함", suggestion: "연속 거리를 짧게 나누고 휴식을 늘려 안정적 스트로크를 지킵니다." },
    { trigger: "이번 주 입수 가능일이 2일로 축소", suggestion: "핵심 기술 드릴을 워밍업에 합치고 한 번에 무리한 거리 보충을 피합니다." },
    { trigger: "이전 CSS 메인 세트가 버거웠음", suggestion: "목표 페이스 품질은 지키되 반복 수를 줄이고 다음 회복 수영을 보호합니다." },
    { trigger: "대회 전 주 피로 누적", suggestion: "총 거리를 크게 줄이고 짧은 레이스 페이스 감각과 출발 리듬만 유지합니다." },
  ],
};

const NOTES_DE: Record<EndurancePlanHubSlug, readonly PhaseCoachAdjustment[]> = {
  "cycling-training-plan": [
    { trigger: "Frühe Müdigkeit beim Wiedereinstieg", suggestion: "Harte Tests verschieben, ruhig aerob fahren und eine lange Ausfahrt schützen." },
    { trigger: "Zusätzliche Gruppenfahrt oder niedriges TSB", suggestion: "Nächste Schwelle in lockeres Rollen tauschen und die lange Samstagsfahrt sichern." },
    { trigger: "Lange Testfahrt kostet mehr Energie", suggestion: "Bergtempo unter der Woche kürzen, damit die lange Wettkampffahrt stark bleibt." },
    { trigger: "Schwere Beine in der Rennwoche", suggestion: "Dauer weiter kürzen und nur kurze Antritte behalten, bis Frische zurückkehrt." },
  ],
  "ironman-70-3-training-plan": [
    { trigger: "Müde Beine beim Drei-Sport-Start", suggestion: "Laufumfang zuerst senken, gelenkschonendes Schwimmen und ruhiges Rad behalten." },
    { trigger: "90-km-Radfahrt am Samstag war schwerer", suggestion: "Sonntagslauf kurz und locker halten, Wochenmitte-Schwimmen und Rad bewahren." },
    { trigger: "Gesamtlast steigt nach langen Koppelblöcken", suggestion: "Neben-Intensität streichen und Verpflegungstest am Wochenende schützen." },
    { trigger: "Restmüdigkeit kurz vor dem Start", suggestion: "Umfang deutlich reduzieren und nur kurze Renntempo-Reize für steigendes TSB halten." },
  ],
  "olympic-triathlon-training-plan": [
    { trigger: "Volle Woche kürzt Schwimmzeit", suggestion: "Füllvolumen streichen und zwei saubere aerobe Schwimmeinheiten schützen." },
    { trigger: "Mehr Radlast macht Laufbeine schwer", suggestion: "Tempolauf unter der Woche drosseln und das Koppeltraining am Samstag behalten." },
    { trigger: "Überstunden streichen Werktagseinheit", suggestion: "Wochenende nicht überladen: kurzes Samstagskoppeln behalten, Sonntag locker laufen." },
    { trigger: "Wenig Schlaf in der Wettkampfwoche", suggestion: "Ausdauerdauer kürzen und nur kurze Wechselreize für Frische behalten." },
  ],
  "swim-training-plan": [
    { trigger: "Verspannte Schultern nach Dauerschwimmen", suggestion: "Strecken in kürzere Intervalle teilen, um saubere Wasserlage zu schützen." },
    { trigger: "Nur 2 Beckentage verfügbar", suggestion: "Technikdrills ins Aufwärmen integrieren statt Meter in eine Einheit zu pressen." },
    { trigger: "CSS-Hauptserie fiel schwerer als üblich", suggestion: "Tempo sauber halten, Wiederholungen kürzen und die nächste lockere Einheit sichern." },
    { trigger: "Wenig Frische in der Taper-Woche", suggestion: "Gesamtmeter deutlich senken und nur kurze Renntempo- und Startreize behalten." },
  ],
};

const NOTES_FR: Record<EndurancePlanHubSlug, readonly PhaseCoachAdjustment[]> = {
  "cycling-training-plan": [
    { trigger: "Fatigue précoce à la reprise", suggestion: "Reporter les tests durs, stabiliser l’endurance et protéger la sortie longue." },
    { trigger: "Sortie de groupe imprévue ou TSB bas", suggestion: "Passer le seuil suivant en récupération souple pour préserver la sortie du week-end." },
    { trigger: "Sortie longue plus exigeante que prévu", suggestion: "Réduire le tempo en semaine afin de garder la sortie spécifique du week-end." },
    { trigger: "Jambes lourdes la semaine de course", suggestion: "Raccourcir la durée totale et ne garder que quelques rappels vifs." },
  ],
  "ironman-70-3-training-plan": [
    { trigger: "Jambes fatiguées en cumulant les 3 sports", suggestion: "Alléger d’abord la course à pied tout en gardant natation et vélo contrôlé." },
    { trigger: "Sortie 90 km de samedi plus dure que prévu", suggestion: "Raccourcir la course du dimanche en footing facile, sans toucher mercredi ni jeudi." },
    { trigger: "Charge globale élevée après gros enchaînements", suggestion: "Retirer l’intensité secondaire en semaine pour protéger la nutrition du week-end." },
    { trigger: "Fatigue persistante avant le départ", suggestion: "Baisser le volume et conserver de brefs rappels d’allure pour faire remonter le TSB." },
  ],
  "olympic-triathlon-training-plan": [
    { trigger: "Semaine chargée avec moins de piscine", suggestion: "Supprimer le remplissage et protéger deux séances fluides de natation." },
    { trigger: "Fatigue en course après hausse vélo", suggestion: "Alléger la vitesse en semaine tout en conservant l’enchaînement du week-end." },
    { trigger: "Heures sup supprimant une séance clé", suggestion: "Ne pas tout entasser le week-end : garder un brick compact samedi et footing dimanche." },
    { trigger: "Sommeil réduit en semaine de course", suggestion: "Réduire la durée aérobie et ne garder que de courts rappels de transition." },
  ],
  "swim-training-plan": [
    { trigger: "Épaules tendues après nage continue", suggestion: "Fractionner en séries plus courtes avec récupération pour garder un geste propre." },
    { trigger: "Accès bassin limité à 2 jours", suggestion: "Intégrer les éducatifs à l’échauffement sans surcharger une seule séance." },
    { trigger: "Série CSS plus difficile que d’habitude", suggestion: "Préserver la qualité d’allure avec moins de répétitions et garder la séance souple suivante." },
    { trigger: "Manque de fraîcheur avant échéance", suggestion: "Couper le volume global et garder seulement de courts blocs à allure cible." },
  ],
};

const NOTES_ES: Record<EndurancePlanHubSlug, readonly PhaseCoachAdjustment[]> = {
  "cycling-training-plan": [
    { trigger: "Fatiga temprana al retomar", suggestion: "Posponer test intensos, afianzar rodaje aeróbico y proteger la tirada larga." },
    { trigger: "Salida grupal extra o TSB bajo", suggestion: "Cambiar el siguiente umbral a rodaje suave para proteger el fondo del fin de semana." },
    { trigger: "Fondo largo más duro de lo previsto", suggestion: "Recortar el tempo entre semana y preservar el bloque largo específico." },
    { trigger: "Piernas cargadas en semana de evento", suggestion: "Reducir duración total y dejar solo activaciones breves para recuperar frescura." },
  ],
  "ironman-70-3-training-plan": [
    { trigger: "Sobrecarga muscular al sumar tres deportes", suggestion: "Recortar impacto de carrera primero manteniendo natación y bici estable." },
    { trigger: "Bici de 90 km del sábado más exigente", suggestion: "Acortar la tirada del domingo a rodaje suave sin alterar miércoles ni jueves." },
    { trigger: "Carga combinada alta tras ladrillos clave", suggestion: "Quitar intensidad secundaria entre semana para proteger la nutrición del fin de semana." },
    { trigger: "Fatiga residual antes de competir", suggestion: "Acortar sesiones largas y dejar solo breves toques de ritmo para subir el TSB." },
  ],
  "olympic-triathlon-training-plan": [
    { trigger: "Semana ocupada con menos piscina", suggestion: "Quitar relleno y proteger dos sesiones limpias de natación más base bici-carrera." },
    { trigger: "Fatiga al correr tras subir volumen de bici", suggestion: "Suavizar la velocidad entre semana y mantener intacto el brick del fin de semana." },
    { trigger: "Horas extra cancelan una sesión clave", suggestion: "No apilar todo en dos días: mantener brick compacto el sábado y rodar suave el domingo." },
    { trigger: "Poco descanso en semana de carrera", suggestion: "Recortar tiempo aeróbico y dejar solo transiciones breves y activación." },
  ],
  "swim-training-plan": [
    { trigger: "Hombros cargados tras nado continuo", suggestion: "Dividir en tramos más cortos con pausa para cuidar la técnica de brazada." },
    { trigger: "Acceso a piscina reducido a 2 días", suggestion: "Sumar técnica al calentamiento sin forzar metros extra en un solo día." },
    { trigger: "Serie CSS más exigente de lo normal", suggestion: "Mantener calidad de ritmo con menos repeticiones y proteger la siguiente sesión suave." },
    { trigger: "Poca frescura antes de la prueba", suggestion: "Bajar metros totales y conservar solo tramos cortos a ritmo objetivo." },
  ],
};

const NOTES_PT_BR: Record<EndurancePlanHubSlug, readonly PhaseCoachAdjustment[]> = {
  "cycling-training-plan": [
    { trigger: "Fadiga cedo ao retomar", suggestion: "Adiar testes fortes, firmar o aeróbico e proteger o pedal longo semanal." },
    { trigger: "Pedal em grupo extra ou TSB baixo", suggestion: "Trocar o próximo limiar por giro leve para proteger o longo do fim de semana." },
    { trigger: "Longo de simulação pesou mais", suggestion: "Reduzir tempo no meio da semana e preservar a resistência específica no sábado." },
    { trigger: "Pernas pesadas na semana da prova", suggestion: "Cortar duração total e manter apenas estímulos curtos para recuperar frescor." },
  ],
  "ironman-70-3-training-plan": [
    { trigger: "Pernas pesadas ao combinar três modalidades", suggestion: "Reduzir impacto da corrida primeiro mantendo natação e bike controlada." },
    { trigger: "Pedal de 90 km no sábado acima do previsto", suggestion: "Encurtar a corrida de domingo para rodagem leve preservando quarta e quinta." },
    { trigger: "Carga combinada alta após transições longas", suggestion: "Cortar intensidade secundária na semana para proteger o treino de nutrição." },
    { trigger: "Fadiga acumulada antes da largada", suggestion: "Encurtar sessões longas e manter toques curtos de ritmo para o TSB subir." },
  ],
  "olympic-triathlon-training-plan": [
    { trigger: "Semana corrida reduz idas à piscina", suggestion: "Cortar volume extra e proteger duas sessões limpas de natação e base bike-corrida." },
    { trigger: "Fadiga na corrida após aumentar bike", suggestion: "Aliviar velocidade na semana mantendo a transição bike-corrida no sábado." },
    { trigger: "Hora extra cancela treino-chave", suggestion: "Não acumular tudo no fim de semana: transição compacta no sábado e corrida leve no domingo." },
    { trigger: "Pouco sono na semana da prova", suggestion: "Reduzir volume aeróbico e manter apenas ativações curtas de transição." },
  ],
  "swim-training-plan": [
    { trigger: "Ombros tensos após nado contínuo", suggestion: "Quebrar em blocos menores com pausa para preservar a técnica." },
    { trigger: "Piscina limitada a 2 dias", suggestion: "Encaixar educativos no aquecimento sem forçar metragem em um único treino." },
    { trigger: "Série CSS mais pesada que o normal", suggestion: "Manter qualidade do ritmo com menos repetições e proteger a sessão leve seguinte." },
    { trigger: "Pouco frescor na semana de polimento", suggestion: "Reduzir bem a metragem e manter apenas tiros curtos no ritmo alvo." },
  ],
};

const NOTES_IT: Record<EndurancePlanHubSlug, readonly PhaseCoachAdjustment[]> = {
  "cycling-training-plan": [
    { trigger: "Fatica precoce alla ripresa", suggestion: "Rimandare i test duri, consolidare l’aerobico e proteggere l’uscita lunga." },
    { trigger: "Uscita di gruppo extra o TSB basso", suggestion: "Cambiare la soglia successiva in scarico agile per salvare il lungo del weekend." },
    { trigger: "Lungo specifico più duro del previsto", suggestion: "Ridurre il medio infrasettimanale e preservare la tenuta nel weekend." },
    { trigger: "Gambe pesanti nella settimana gara", suggestion: "Tagliare la durata complessiva lasciando solo brevi richiami per ritrovare brillantezza." },
  ],
  "ironman-70-3-training-plan": [
    { trigger: "Affaticamento muscolare sommando i 3 sport", suggestion: "Ridurre prima l’impatto della corsa mantenendo nuoto e bici controllata." },
    { trigger: "Lungo bici da 90 km più pesante", suggestion: "Accorciare la corsa di domenica a fondo facile lasciando intatti mercoledì e giovedì." },
    { trigger: "Carico combinato alto dopo i combinati chiave", suggestion: "Togliere l’intensità secondaria in settimana per proteggere il test nutrizione." },
    { trigger: "Stanchezza residua prima della gara", suggestion: "Accorciare le sedute lunghe e tenere solo brevi richiami ritmo gara per far risalire il TSB." },
  ],
  "olympic-triathlon-training-plan": [
    { trigger: "Settimana piena con meno piscina", suggestion: "Eliminare il riempimento e proteggere due ingressi puliti in vasca più base bici-corsa." },
    { trigger: "Corsa pesante dopo aumento in bici", suggestion: "Alleggerire la velocità in settimana tenendo saldo il combinato del weekend." },
    { trigger: "Straordinari cancellano una seduta chiave", suggestion: "Non ammassare tutto in due giorni: combinato compatto sabato e corsa facile domenica." },
    { trigger: "Sonno ridotto nella settimana gara", suggestion: "Ridurre la durata aerobica mantenendo solo brevi richiami di transizione." },
  ],
  "swim-training-plan": [
    { trigger: "Spalle rigide dopo nuoto continuo", suggestion: "Spezzare in tratti più brevi con recupero per mantenere una bracciata pulita." },
    { trigger: "Vasca disponibile solo 2 giorni", suggestion: "Inserire gli esercizi nel riscaldamento senza forzare metri in un solo giorno." },
    { trigger: "Serie CSS più impegnativa del solito", suggestion: "Tenere pulito il passo riducendo le ripetizioni e proteggere la seduta facile seguente." },
    { trigger: "Poca freschezza nello scarico", suggestion: "Tagliare i metri totali lasciando solo brevi richiami al passo gara." },
  ],
};

export function getPhaseTimelineCopy(
  slug: EndurancePlanHubSlug,
  lang: string,
): PhaseTimelineCopy {
  const chrome = CHROME_BY_LOCALE[lang] ?? CHROME_BY_LOCALE.en;
  const map =
    lang === "zh"
      ? NOTES_ZH
      : lang === "zh-hant"
        ? NOTES_ZH_HANT
        : lang === "ja"
          ? NOTES_JA
          : lang === "ko"
            ? NOTES_KO
            : lang === "de"
              ? NOTES_DE
              : lang === "fr"
                ? NOTES_FR
                : lang === "es"
                  ? NOTES_ES
                  : lang === "pt-BR"
                    ? NOTES_PT_BR
                    : lang === "it"
                      ? NOTES_IT
                      : NOTES_EN;

  return {
    ...chrome,
    notes: map[slug],
  };
}

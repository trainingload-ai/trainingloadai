import { Injectable } from '@nestjs/common';
import type { SupportedAppLocale } from '@/utils/locale.util';
import {
  addCompetitionDays,
  competitionDateToYmd,
  differenceInCompetitionDays,
  parseCompetitionYmd,
} from './competition-calendar.util';
import type {
  CompetitionImpactInput,
  CompetitionImpactInputEvent,
  CompetitionImpactLevel,
  CompetitionImpactResult,
} from './competition-impact.types';

const importanceWeeks = {
  LOW: { pre: 1, post: 1, level: 'LOW' },
  MEDIUM: { pre: 3, post: 1, level: 'MEDIUM' },
  HIGH: { pre: 8, post: 2, level: 'HIGH' },
  CRITICAL: { pre: 12, post: 3, level: 'CRITICAL' },
} as const;

type FallbackLanguage = 'zh' | 'zh-hant' | 'en';

function resolveFallbackLanguage(locale: SupportedAppLocale): FallbackLanguage {
  if (locale === 'zh') return 'zh';
  if (locale === 'zh-hant') return 'zh-hant';
  return 'en';
}

function formatNumber(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function formatEnglishCount(count: number, singular: string): string {
  return `${count} ${count === 1 ? singular : `${singular}s`}`;
}

function formatEventLabel(
  event: CompetitionImpactInputEvent,
  lang: FallbackLanguage,
): string {
  const distanceMeters = event.distanceMeters;
  const hasDistance = typeof distanceMeters === 'number' && distanceMeters > 0;
  const km = hasDistance ? distanceMeters / 1000 : 0;

  if (event.sportType === 'RUN' && hasDistance) {
    if (km >= 42 && km <= 42.5) {
      return lang === 'zh'
        ? '全程马拉松'
        : lang === 'zh-hant'
          ? '全程馬拉松'
          : 'marathon';
    }
    if (km >= 21 && km <= 21.3) {
      return lang === 'zh'
        ? '半程马拉松'
        : lang === 'zh-hant'
          ? '半程馬拉松'
          : 'half marathon';
    }
  }

  const distanceLabel = hasDistance
    ? lang === 'zh' || lang === 'zh-hant'
      ? `${formatNumber(km)} 公里`
      : `${formatNumber(km)} km`
    : null;

  if (lang === 'zh') {
    const sport =
      event.sportType === 'RUN'
        ? '跑步比赛'
        : event.sportType === 'CYCLING'
          ? '骑行赛'
          : event.sportType === 'SWIM'
            ? '游泳赛'
            : '比赛';
    return distanceLabel ? `${distanceLabel}${sport}` : sport;
  }
  if (lang === 'zh-hant') {
    const sport =
      event.sportType === 'RUN'
        ? '跑步賽事'
        : event.sportType === 'CYCLING'
          ? '騎行賽'
          : event.sportType === 'SWIM'
            ? '游泳賽'
            : '賽事';
    return distanceLabel ? `${distanceLabel}${sport}` : sport;
  }
  const sport =
    event.sportType === 'RUN'
      ? 'race'
      : event.sportType === 'CYCLING'
        ? 'cycling event'
        : event.sportType === 'SWIM'
          ? 'swim event'
          : 'event';
  return distanceLabel ? `${distanceLabel} ${sport}` : sport;
}

function buildBaselineDescription(
  input: CompetitionImpactInput,
  lang: FallbackLanguage,
): string | null {
  const count = input.athlete.averageWeek.activityCount;
  const longestMin = input.athlete.longestSession?.durationMin ?? 0;
  if (
    input.athlete.personalizationReadiness === 'none' ||
    (count <= 0 && longestMin <= 0)
  ) {
    return null;
  }
  const weeklyLabel = formatNumber(Math.max(count, 0.5));
  const longestLabel = Math.round(longestMin);
  if (lang === 'zh') {
    return longestLabel > 0
      ? `周均约 ${weeklyLabel} 次、最长单次 ${longestLabel} 分钟`
      : `周均约 ${weeklyLabel} 次`;
  }
  if (lang === 'zh-hant') {
    return longestLabel > 0
      ? `週均約 ${weeklyLabel} 次、最長單次 ${longestLabel} 分鐘`
      : `週均約 ${weeklyLabel} 次`;
  }
  const sessionWord = weeklyLabel === '1' ? 'session' : 'sessions';
  return longestLabel > 0
    ? `~${weeklyLabel} ${sessionWord} a week and a ${longestLabel}-minute longest session`
    : `~${weeklyLabel} ${sessionWord} a week`;
}

function needsEnduranceBuild(
  input: CompetitionImpactInput,
  event: CompetitionImpactInputEvent,
): boolean {
  const longestMin = input.athlete.longestSession?.durationMin ?? 0;
  const distanceKm = (event.distanceMeters ?? 0) / 1000;
  if (event.sportType === 'RUN') {
    if (distanceKm >= 40) return longestMin < 130;
    if (distanceKm >= 20) return longestMin < 80;
    if (distanceKm >= 10) return longestMin < 50;
  }
  if (event.sportType === 'CYCLING' && distanceKm >= 80) {
    return longestMin < 150;
  }
  return longestMin < 45;
}

function buildCoachReasoningSummary(
  input: CompetitionImpactInput,
  event: CompetitionImpactInputEvent,
  relevant: boolean,
  taperDays: number,
  postWeeks: number,
): string {
  const lang = resolveFallbackLanguage(input.locale);
  const anchorDate = parseCompetitionYmd(input.anchorDate, 'anchorDate');
  const eventDate = parseCompetitionYmd(event.startDate, 'event.startDate');
  const eventEndDate = event.endDate
    ? parseCompetitionYmd(event.endDate, 'event.endDate')
    : eventDate;
  const daysUntil = differenceInCompetitionDays(eventDate, anchorDate);
  const daysAfterEnd = differenceInCompetitionDays(anchorDate, eventEndDate);
  const weeksUntil = Math.max(1, Math.round(daysUntil / 7));
  const eventLabel = formatEventLabel(event, lang);
  const baseline = buildBaselineDescription(input, lang);
  const enduranceGap = needsEnduranceBuild(input, event);
  const isRun = event.sportType === 'RUN';
  const taperPhraseZh = taperDays >= 10 ? '赛前 1–2 周' : '赛前几天';
  const taperPhraseHant = taperDays >= 10 ? '賽前 1–2 週' : '賽前幾天';
  const taperPhraseEn = taperDays >= 10 ? '1–2 week' : 'short';
  const recoveryLabel =
    lang === 'zh'
      ? `${postWeeks} 周轻松恢复`
      : lang === 'zh-hant'
        ? `${postWeeks} 週輕鬆恢復`
        : `${formatEnglishCount(postWeeks, 'week')} of easy recovery`;

  if (!relevant) {
    if (lang === 'zh') {
      return `这场${eventLabel}距离现在还比较远，眼下不用打乱日常训练，按稳步提升有氧基础的思路推进就很从容。现阶段先把每周规律训练和基础耐力打牢，同时保持动作轻松可控。等临近赛前几周再逐步切入专项强度和赛前减量，比赛后留出 ${recoveryLabel}。`;
    }
    if (lang === 'zh-hant') {
      return `這場${eventLabel}距離現在還比較遠，眼下不用打亂日常訓練，按穩步累積有氧基礎的節奏推進就很從容。現階段先把每週規律訓練與基礎耐力打牢，保持體感輕鬆可控。等接近賽前幾週再切入專項強度與賽前減量，賽後預留 ${recoveryLabel}。`;
    }
    return `This ${eventLabel} is still far enough away that you do not need to reshape this week's routine around it yet. Keep your focus on steady weekly consistency and relaxed aerobic endurance for now. Closer to race season, you will shift into race-specific work, a brief pre-race taper, race day, and ${recoveryLabel}.`;
  }

  if (daysUntil < 0 && daysAfterEnd > 0) {
    if (lang === 'zh') {
      return `这场${eventLabel}刚结束 ${daysAfterEnd} 天，身体正处在赛后修复期，当下最重要的是让肌肉与神经系统充分恢复。未来几天以充足睡眠、放松拉伸和轻松恢复活动为主，暂时避开高强度和长距离训练。等赛后 ${recoveryLabel}结束后，再按体感循序回到常规训练节奏。`;
    }
    if (lang === 'zh-hant') {
      return `這場${eventLabel}剛結束 ${daysAfterEnd} 天，身體正處於賽後修復期，當下最重要的是讓肌肉與神經系統充分恢復。未來幾天以充足睡眠、放鬆伸展與輕鬆恢復活動為主，暫時避開高強度與長距離訓練。等賽後 ${recoveryLabel}結束後，再依體感循序回到常規訓練節奏。`;
    }
    return `This ${eventLabel} wrapped up ${formatEnglishCount(daysAfterEnd, 'day')} ago, so your body is still in its post-race repair phase and recovery comes first. Keep the next few days focused on sleep, gentle movement, and easy recovery rather than jumping back into hard or long workouts. Once ${recoveryLabel} is behind you, ease back into your regular training rhythm based on how your body feels.`;
  }

  if (daysUntil <= 0) {
    if (lang === 'zh') {
      return `今天就是这场${eventLabel}的比赛日，体能储备已经就位，带着轻松平稳的心态执行自己的节奏即可。赛前做好简短热身与补给，避免临时改变策略或额外加练。顺利完赛后安排 ${recoveryLabel}，再逐步回到常规训练节奏。`;
    }
    if (lang === 'zh-hant') {
      return `今天就是這場${eventLabel}的比賽日，體能儲備已經就位，帶著輕鬆平穩的心態執行自己的節奏即可。賽前做好簡短熱身與補給，避免臨時改變策略或額外加練。順利完賽後安排 ${recoveryLabel}，再循序回到常規訓練節奏。`;
    }
    return `Race day is here for this ${eventLabel}, and the work is already done—stay calm and execute your own pacing. Keep your warm-up and fueling simple without making last-minute changes or adding extra effort. Afterward, protect ${recoveryLabel} before ramping regular training back up.`;
  }

  if (daysUntil <= 14) {
    if (lang === 'zh') {
      const sentence1 = baseline
        ? `按你近期${baseline}的底子，距离这场${eventLabel}只剩 ${daysUntil} 天，现在体能框架已经定型，保住新鲜感和完赛状态比硬补课更关键。`
        : `距离这场${eventLabel}只剩 ${daysUntil} 天，眼下最重要的是控制好赛前体能消耗，稳稳以完赛和良好体感为先。`;
      const sentence2 =
        '接下来把训练量收下来，只保留少量轻松有氧和简短的目标节奏唤醒，千万别在最后阶段临时补大课。';
      const sentence3 = `这 ${daysUntil} 天顺着赛前减量稳步过渡到比赛日，完赛后再留出 ${recoveryLabel} 让身体彻底消化负荷。`;
      return `${sentence1}${sentence2}${sentence3}`;
    }
    if (lang === 'zh-hant') {
      const sentence1 = baseline
        ? `按你近期${baseline}的底子，距離這場${eventLabel}只剩 ${daysUntil} 天，現在體能基礎已經定型，保住新鮮感比硬補課更關鍵。`
        : `距離這場${eventLabel}只剩 ${daysUntil} 天，眼下最重要的是控制賽前消耗，以穩定完賽與良好體感為先。`;
      const sentence2 =
        '接下來把訓練量收下來，只保留輕鬆有氧與簡短的目標節奏喚醒，避免最後階段臨時補大課。';
      const sentence3 = `這 ${daysUntil} 天順著賽前減量平穩過渡到比賽日，完賽後安排 ${recoveryLabel} 讓身體充分恢復。`;
      return `${sentence1}${sentence2}${sentence3}`;
    }
    const daysText = formatEnglishCount(daysUntil, 'day');
    const sentence1 = baseline
      ? `With your recent base of ${baseline} and only ${daysText} until this ${eventLabel}, your fitness is already built and showing up fresh matters far more than chasing extra volume.`
      : `With only ${daysText} until this ${eventLabel}, managing fatigue and arriving fresh is the priority for a smooth race day.`;
    const sentence2 =
      'Trim overall training volume now, keep a few short race-pace touches to stay crisp, and skip any late make-up workouts.';
    const sentence3 = `Ease through this final taper into race day, then protect ${recoveryLabel} afterward so your body rebounds cleanly.`;
    return `${sentence1} ${sentence2} ${sentence3}`;
  }

  if (daysUntil <= 49) {
    if (lang === 'zh') {
      const sentence1 = baseline
        ? enduranceGap
          ? `按你近期${baseline}的底子，距离这场${eventLabel}还有 ${weeksUntil} 周，稳步推进可以顺利完成，眼下最需要补齐的是单次持续耐力和专项节奏感。`
          : `按你近期${baseline}的底子，距离这场${eventLabel}还有 ${weeksUntil} 周，整体底子不错，把专项配速和恢复节奏衔接好就能稳定发挥。`
        : `目前还没有你的近期训练记录，但距离这场${eventLabel}还有 ${weeksUntil} 周，立刻建立规律训练节奏并循序加量，依然有机会稳妥完赛。`;
      const sentence2 = baseline
        ? enduranceGap
          ? '接下来几周先把每周一次的稍长耐力课稳稳拉长，同时穿插一次贴近比赛节奏的专项练习，避免突然堆量。'
          : '接下来以贴近比赛目标的节奏和配速练习为主，保持每周核心课次间距，不要把高强度课堆在一起。'
        : isRun
          ? '眼下先把每周 3 次左右的轻松有氧和一次循序拉长的耐力课跑稳，让身体尽快适应持续运动负荷。'
          : '眼下先把每周 3 次左右的轻松有氧和一次循序拉长的耐力课练稳，让身体尽快适应持续运动负荷。';
      const sentence3 = `整体安排上，前几周做好专项强化与耐力巩固，${taperPhraseZh}开始减量蓄力，比赛日稳健执行，赛后留出 ${recoveryLabel}。`;
      return `${sentence1}${sentence2}${sentence3}`;
    }
    if (lang === 'zh-hant') {
      const sentence1 = baseline
        ? enduranceGap
          ? `按你近期${baseline}的底子，距離這場${eventLabel}還有 ${weeksUntil} 週，穩步推進可以順利完賽，眼下最需要補強的是單次持續耐力與專項節奏感。`
          : `按你近期${baseline}的底子，距離這場${eventLabel}還有 ${weeksUntil} 週，整體底子不錯，把專項配速與恢復節奏接順就能穩定發揮。`
        : `目前還沒有你的近期訓練紀錄，但距離這場${eventLabel}還有 ${weeksUntil} 週，立刻建立規律訓練節奏並循序加量，依然有機會穩妥完賽。`;
      const sentence2 = baseline
        ? enduranceGap
          ? '接下來幾週先把每週一次的長耐力課循序拉長，搭配一次貼近比賽節奏的專項練習，避免突然堆量。'
          : '接下來以貼近比賽目標的配速與節奏訓練為主，拉開關鍵課次間距，別把高強度堆在一起。'
        : '眼下先把每週規律的輕鬆有氧與一次漸進拉長的耐力課穩住，讓身體平順適應負荷。';
      const sentence3 = `整體節奏上，前幾週專注專項強化與耐力鞏固，${taperPhraseHant}開始減量蓄力，比賽日穩健發揮，賽後保留 ${recoveryLabel}。`;
      return `${sentence1}${sentence2}${sentence3}`;
    }
    const weeksText = formatEnglishCount(weeksUntil, 'week');
    const sentence1 = baseline
      ? enduranceGap
        ? `With your recent base of ${baseline} and ${weeksText} until this ${eventLabel}, finishing well is realistic, and your main limiter right now is single-session endurance.`
        : `With your recent base of ${baseline} and ${weeksText} until this ${eventLabel}, your foundation is in a good place to sharpen for a strong effort.`
      : `Even without recent logged sessions yet, you have ${weeksText} until this ${eventLabel}, which is enough time to build a steady baseline for a controlled finish if you start right away.`;
    const sentence2 = baseline
      ? enduranceGap
        ? 'Focus the next few weeks on steadily extending your weekly long session and adding controlled race-pace efforts without jumping volume too fast.'
        : 'Focus on race-specific pacing and tempo work while spacing key sessions cleanly so fatigue never piles up.'
      : 'Start immediately with consistent easy aerobic sessions each week and gradually extend one longer outing to build durable stamina.';
    const sentence3 = `Plan for targeted race-specific work over the next few weeks, shift into a ${taperPhraseEn} taper before race day, execute calmly on the day, and follow up with ${recoveryLabel}.`;
    return `${sentence1} ${sentence2} ${sentence3}`;
  }

  // Far horizon (>= 8 weeks)
  if (lang === 'zh') {
    const sentence1 = baseline
      ? enduranceGap
        ? `按你目前${baseline}的底子，距离这场${eventLabel}还有 ${weeksUntil} 周，稳步推进完全可以顺利完赛，核心短板是单次耐力还偏短。`
        : `按你目前${baseline}的底子，距离这场${eventLabel}还有 ${weeksUntil} 周，备赛时间很充裕，完全有机会按部就班把状态推到理想水平。`
      : `目前还没有你的近期训练记录，但距离这场${eventLabel}还有 ${weeksUntil} 周，现在从零建立规律习惯时间很充裕，完全可以稳妥备赛。`;
    const sentence2 = baseline
      ? enduranceGap
        ? '现阶段重点是把每周训练频次稳住，并循序拉长每周最长单次有氧时长，先把耐力底盘垫厚再补专项配速。'
        : isRun
          ? '现阶段继续巩固每周有氧跑量与训练连续性，随着状态提升逐步加入贴近目标配速的专项节奏课。'
          : '现阶段继续巩固每周有氧训练量与训练连续性，随着状态提升逐步加入贴近目标配速的专项节奏课。'
      : '眼下先把每周 2–3 次轻松有氧的固定习惯建立起来，等身体适应后再循序拉长单次耐力时长和专项节奏。';
    const sentence3 = `大致节奏可以按“现在打牢有氧基础 → 赛前几周专项强化 → ${taperPhraseZh}减量（Taper） → 比赛日 → 赛后 ${recoveryLabel}”稳步推进。`;
    return `${sentence1}${sentence2}${sentence3}`;
  }
  if (lang === 'zh-hant') {
    const sentence1 = baseline
      ? enduranceGap
        ? `按你目前${baseline}的底子，距離這場${eventLabel}還有 ${weeksUntil} 週，穩步推進完全可以順利完賽，核心短板是單次耐力還偏短。`
        : `按你目前${baseline}的底子，距離這場${eventLabel}還有 ${weeksUntil} 週，備賽時間相當充裕，完全有機會按部就班把狀態推向理想水準。`
      : `目前還沒有你的近期訓練紀錄，但距離這場${eventLabel}還有 ${weeksUntil} 週，現在開始建立規律訓練習慣時間非常充裕，可以穩妥備賽。`;
    const sentence2 = baseline
      ? enduranceGap
        ? '現階段重點是穩住每週訓練頻次，並循序拉長每週最長單次有氧時間，先把耐力底盤打厚再補專項配速。'
        : '現階段持續鞏固有氧基礎與訓練連續性，隨著狀態提升逐步加入貼近比賽目標的專項節奏課。'
      : '眼下先把每週 2–3 次輕鬆有氧的固定節奏建起來，等身體適應後再循序拉長單次耐力與專項配速。';
    const sentence3 = `整體節奏可按「現在打牢有氧基礎 → 賽前幾週專項強化 → ${taperPhraseHant}減量（Taper） → 比賽日 → 賽後 ${recoveryLabel}」循序推進。`;
    return `${sentence1}${sentence2}${sentence3}`;
  }
  const weeksText = formatEnglishCount(weeksUntil, 'week');
  const sentence1 = baseline
    ? enduranceGap
      ? `With your current base of ${baseline} and ${weeksText} until this ${eventLabel}, finishing comfortably is well within reach, and your main limiter right now is single-session endurance.`
      : `With your current base of ${baseline} and ${weeksText} until this ${eventLabel}, you have plenty of runway to build steadily toward a strong race day.`
    : `There are no recent sessions logged yet, but with ${weeksText} until this ${eventLabel}, you have a comfortable runway to build from scratch and prepare steadily.`;
  const sentence2 = baseline
    ? enduranceGap
      ? 'Focus right now on keeping weekly consistency steady and gradually extending your longest aerobic session before layering in race-specific pace work.'
      : 'Keep building consistent aerobic volume now and gradually introduce race-specific pacing and tempo efforts as your base deepens.'
    : 'Start by locking in a steady habit of 2–3 easy aerobic sessions a week, then gradually extend your longest session and add race-specific pacing.';
  const sentence3 = `Follow a clear progression from base building now, into race-specific sharpening in the final weeks, a ${taperPhraseEn} pre-race taper, race day, and ${recoveryLabel}.`;
  return `${sentence1} ${sentence2} ${sentence3}`;
}

function buildLowDataAssumption(lang: FallbackLanguage): string {
  if (lang === 'zh') {
    return '近期训练记录较少，当前节奏建议以循序渐进、确保无伤完赛为前提。';
  }
  if (lang === 'zh-hant') {
    return '近期訓練紀錄較少，目前節奏建議以循序漸進、確保無傷完賽為前提。';
  }
  return 'Recent training history is limited, so this progression prioritizes gradual, sustainable buildup.';
}

function buildConflictSummary(gapDays: number, lang: FallbackLanguage): string {
  if (lang === 'zh') {
    return `两场核心目标赛之间只隔了 ${gapDays} 天，很难两场都拉到巅峰状态，建议明确主次并给两场之间留出恢复缓冲。`;
  }
  if (lang === 'zh-hant') {
    return `兩場核心目標賽之間只隔了 ${gapDays} 天，很難兩場都調整到巔峰，建議明確主次並在兩場之間留出恢復緩衝。`;
  }
  return `Two primary target races are only ${formatEnglishCount(gapDays, 'day')} apart, which is too tight to peak fully for both—pick one main goal and protect recovery in between.`;
}

function buildCombinedStrategySummary(
  relevantCount: number,
  lang: FallbackLanguage,
): string {
  if (relevantCount > 0) {
    if (lang === 'zh') {
      return '围绕即将到来的赛事按部就班推进基础积累、专项强化与赛前减量，并在赛后留足恢复时间。';
    }
    if (lang === 'zh-hant') {
      return '圍繞即將到來的賽事循序推進基礎累積、專項強化與賽前減量，並在賽後留足恢復時間。';
    }
    return 'Build steadily through base work, race-specific sharpening, and a clean pre-race taper, leaving enough recovery after race day.';
  }
  if (lang === 'zh') {
    return '近期没有临近赛事打乱节奏，可以专注打牢日常有氧基础和训练连续性。';
  }
  if (lang === 'zh-hant') {
    return '近期沒有臨近賽事打亂節奏，可以專注打牢日常有氧基礎與訓練連續性。';
  }
  return 'No upcoming races require immediate schedule adjustments right now, so stay focused on steady aerobic consistency.';
}

@Injectable()
export class CompetitionImpactFallback {
  readonly version = 'competition-impact-fallback-v2';

  build(input: CompetitionImpactInput): CompetitionImpactResult {
    const lang = resolveFallbackLanguage(input.locale);
    const eventAssessments = input.events.map((event) => {
      const defaults = importanceWeeks[event.importance];
      const longDistance =
        (event.sportType === 'RUN' &&
          Number(event.distanceMeters ?? 0) >= 21_097) ||
        Number(event.distanceMeters ?? 0) >= 100_000;
      const preWeeks = defaults.pre + (longDistance ? 4 : 0);
      const postWeeks = defaults.post + (longDistance ? 1 : 0);
      const eventDate = parseCompetitionYmd(event.startDate, 'event.startDate');
      const eventEndDate = event.endDate
        ? parseCompetitionYmd(event.endDate, 'event.endDate')
        : eventDate;
      const influenceStart = addCompetitionDays(eventDate, -preWeeks * 7);
      const influenceEnd = addCompetitionDays(eventEndDate, postWeeks * 7);
      const relevant =
        competitionDateToYmd(influenceStart)! <= input.scope.endDate &&
        competitionDateToYmd(influenceEnd)! >= input.scope.startDate;
      const current = input.anchorDate;
      const currentImpactLevel: CompetitionImpactLevel =
        relevant &&
        current >= competitionDateToYmd(addCompetitionDays(eventDate, -14))! &&
        current <= competitionDateToYmd(influenceEnd)!
          ? defaults.level
          : relevant
            ? event.importance === 'LOW'
              ? 'LOW'
              : 'MEDIUM'
            : 'LOW';
      const taperDays =
        event.importance === 'CRITICAL'
          ? 14
          : event.importance === 'HIGH'
            ? 10
            : 3;

      if (!relevant) {
        return {
          eventId: event.id,
          relevant: false,
          confidence: 0,
          currentImpactLevel: 'LOW' as const,
          influenceWindow: null,
          phases: [],
          constraints: [],
          reasoningSummary: buildCoachReasoningSummary(
            input,
            event,
            false,
            taperDays,
            postWeeks,
          ),
          evidence: [`event.importance=${event.importance}`],
          assumptions: [buildLowDataAssumption(lang)],
          riskFlags: [],
        };
      }

      const recoveryStart = addCompetitionDays(eventEndDate, 1);
      return {
        eventId: event.id,
        relevant: true,
        confidence: 0,
        currentImpactLevel,
        influenceWindow: {
          startDate: competitionDateToYmd(influenceStart)!,
          endDate: competitionDateToYmd(influenceEnd)!,
          preEventWeeks: preWeeks,
          postEventWeeks: postWeeks,
        },
        phases: [
          {
            type: 'GENERAL_PREPARATION' as const,
            startDate: competitionDateToYmd(influenceStart)!,
            endDate: competitionDateToYmd(
              addCompetitionDays(eventDate, -taperDays - 1),
            )!,
            impactLevel: currentImpactLevel,
          },
          {
            type: 'TAPER' as const,
            startDate: competitionDateToYmd(
              addCompetitionDays(eventDate, -taperDays),
            )!,
            endDate: competitionDateToYmd(addCompetitionDays(eventDate, -1))!,
            impactLevel: defaults.level,
          },
          {
            type: 'EVENT' as const,
            startDate: event.startDate,
            endDate: event.endDate ?? event.startDate,
            impactLevel: defaults.level,
          },
          {
            type: 'RECOVERY' as const,
            startDate: competitionDateToYmd(recoveryStart)!,
            endDate: competitionDateToYmd(influenceEnd)!,
            impactLevel: defaults.level,
          },
        ],
        constraints: [
          {
            type: 'PROTECT_EVENT_DAY' as const,
            startDate: event.startDate,
            endDate: event.endDate ?? event.startDate,
            strength: defaults.level,
            parameters: {},
          },
          {
            type: 'AVOID_LATE_MAKEUP_SESSION' as const,
            startDate: competitionDateToYmd(
              addCompetitionDays(eventDate, -taperDays),
            )!,
            endDate: event.startDate,
            strength: defaults.level,
            parameters: {},
          },
          {
            type: 'REDUCE_VOLUME' as const,
            startDate: competitionDateToYmd(
              addCompetitionDays(eventDate, -taperDays),
            )!,
            endDate: competitionDateToYmd(addCompetitionDays(eventDate, -1))!,
            strength: defaults.level,
            parameters: {
              targetVolumeRatio: event.importance === 'CRITICAL' ? 0.65 : 0.8,
            },
          },
          {
            type: 'LIMIT_INTENSITY_DENSITY' as const,
            startDate: competitionDateToYmd(
              addCompetitionDays(eventDate, -taperDays),
            )!,
            endDate: competitionDateToYmd(addCompetitionDays(eventDate, -1))!,
            strength: defaults.level,
            parameters: { maxHardSessionsPer7Days: 1 },
          },
          {
            type: 'POST_EVENT_RECOVERY' as const,
            startDate: competitionDateToYmd(recoveryStart)!,
            endDate: competitionDateToYmd(influenceEnd)!,
            strength: defaults.level,
            parameters: {
              noHardSessionsDays: event.importance === 'CRITICAL' ? 5 : 3,
            },
          },
        ],
        reasoningSummary: buildCoachReasoningSummary(
          input,
          event,
          true,
          taperDays,
          postWeeks,
        ),
        evidence: [
          `event.importance=${event.importance}`,
          `event.distanceMeters=${event.distanceMeters ?? 'unknown'}`,
        ],
        assumptions: [buildLowDataAssumption(lang)],
        riskFlags: ['AI_ASSESSMENT_UNAVAILABLE'],
      };
    });

    const relevant = eventAssessments.filter(
      (assessment) => assessment.relevant,
    );
    const levelOrder: CompetitionImpactLevel[] = [
      'LOW',
      'MEDIUM',
      'HIGH',
      'CRITICAL',
    ];
    const overallLevel = relevant.reduce<CompetitionImpactLevel>(
      (highest, assessment) =>
        levelOrder.indexOf(assessment.currentImpactLevel) >
        levelOrder.indexOf(highest)
          ? assessment.currentImpactLevel
          : highest,
      'LOW',
    );
    const conflicts: CompetitionImpactResult['combinedImpact']['conflicts'] =
      [];
    const critical = input.events.filter(
      (event) =>
        event.importance === 'CRITICAL' &&
        relevant.some((assessment) => assessment.eventId === event.id),
    );
    for (let i = 0; i < critical.length; i += 1) {
      for (let j = i + 1; j < critical.length; j += 1) {
        const firstDate = parseCompetitionYmd(
          critical[i].startDate,
          'event.startDate',
        );
        const secondDate = parseCompetitionYmd(
          critical[j].startDate,
          'event.startDate',
        );
        const gapDays = Math.abs(
          Math.round((secondDate.getTime() - firstDate.getTime()) / 86_400_000),
        );
        if (gapDays > 42) continue;
        conflicts.push({
          eventIds: [critical[i].id, critical[j].id],
          type: 'CRITICAL_EVENT_RECOVERY_CONFLICT',
          severity: 'CRITICAL',
          summary: buildConflictSummary(gapDays, lang),
        });
      }
    }
    return {
      schemaVersion: 1,
      assessmentDate: input.anchorDate,
      eventAssessments,
      combinedImpact: {
        overallLevel,
        conflicts,
        strategySummary: buildCombinedStrategySummary(relevant.length, lang),
      },
    };
  }
}

import type { CoachQueryYield } from './coach-query-yield';
import type { I18nService } from 'nestjs-i18n';
import {
  resolveSupportedLocale,
  type SupportedAppLocale,
} from '@/utils/locale.util';
import type { CoachReplyLanguageSource } from '@shared/coach-reply-language';
import { isCoachUiSurfaceToolName } from './coach-message.util';

export type CoachTurnLanguageResolution = {
  locale: SupportedAppLocale;
  source: CoachReplyLanguageSource;
  detectedNonUiLanguage?: boolean;
};

type LatinLocale = 'en' | 'it' | 'es' | 'fr' | 'de' | 'pt-BR';

const EXPLICIT_LANGUAGE_PATTERNS: ReadonlyArray<
  readonly [SupportedAppLocale, RegExp]
> = [
  [
    'zh-hant',
    /(?:用|說|使用|請講|請用)\s*(?:繁體中文|繁体中文)|(?:reply|respond|answer|write|speak|talk)\s+in\s+traditional\s+chinese/i,
  ],
  [
    'zh',
    /(?:用|说|使用|请讲|请用)\s*(?:简体)?中文|(?:reply|respond|answer|write|speak|talk)\s+in\s+(?:simplified\s+)?chinese/i,
  ],
  [
    'en',
    /(?:用|说|使用|请用)\s*(?:英语|英文)|(?:reply|respond|answer|write|speak|talk)\s+in\s+english|(?:rispondi|parla|scrivi)\s+in\s+inglese|(?:responde|habla|escribe)\s+en\s+ingl[eé]s|(?:réponds|reponds|parle|écris|ecris)\s+en\s+anglais|(?:antworte|sprich|schreib)\s+auf\s+englisch|(?:responda|fale|escreva)\s+em\s+ingl[eê]s/i,
  ],
  [
    'it',
    /(?:用|说|使用|请用)\s*(?:意大利语|意语)|(?:reply|respond|answer|write|speak|talk)\s+in\s+italian|(?:rispondi|parla|scrivi)\s+in\s+italiano|\bin\s+italiano\s*(?:per\s+favore|grazie)?[.!?]*$/i,
  ],
  [
    'es',
    /(?:用|说|使用|请用)\s*(?:西班牙语|西语)|(?:reply|respond|answer|write|speak|talk)\s+in\s+spanish|(?:responde|contesta|habla|escribe)\s+en\s+espa[nñ]ol|\ben\s+espa[nñ]ol\s*(?:por\s+favor|gracias)?[.!?]*$/i,
  ],
  [
    'fr',
    /(?:用|说|使用|请用)\s*法语|(?:reply|respond|answer|write|speak|talk)\s+in\s+french|(?:réponds|reponds|parle|écris|ecris)\s+en\s+fran[cç]ais|\ben\s+fran[cç]ais\s*(?:s'il\s+vous\s+pla[iî]t|merci)?[.!?]*$/i,
  ],
  [
    'de',
    /(?:用|说|使用|请用)\s*德语|(?:reply|respond|answer|write|speak|talk)\s+in\s+german|(?:antworte|sprich|schreib)\s+auf\s+deutsch|\bauf\s+deutsch\s*(?:bitte|danke)?[.!?]*$/i,
  ],
  [
    'pt-BR',
    /(?:用|说|使用|请用)\s*(?:葡萄牙语|葡语)|(?:reply|respond|answer|write|speak|talk)\s+in\s+(?:brazilian\s+)?portuguese|(?:responda|fale|escreva)\s+em\s+portugu[eê]s|\bem\s+portugu[eê]s\s*(?:por\s+favor|obrigado|obrigada)?[.!?]*$/i,
  ],
  [
    'ja',
    /(?:用|说|使用|请用)\s*日语|(?:reply|respond|answer|write|speak|talk)\s+in\s+japanese|日本語で(?:答えて|返事|返信|教えて|話して|お願いします)?/i,
  ],
  [
    'ko',
    /(?:用|说|使用|请用)\s*韩语|(?:reply|respond|answer|write|speak|talk)\s+in\s+korean|한국어로\s*(?:답해|답변|말해|알려|부탁)/i,
  ],
];

const TRADITIONAL_ONLY_HAN_RE =
  /[體繁說請這為會時來後點麼運動訓練週課長還給進讓該過沒對經開問區間強負賽計劃幫]/;
const SIMPLIFIED_ONLY_HAN_RE =
  /[体简说请这为会时来后点么运动训练课长还给进让该过没对经开问区间负赛计划帮]/;
const NON_UI_SCRIPT_RE =
  /[\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Greek}\p{Script=Hebrew}\p{Script=Thai}\p{Script=Devanagari}]/gu;

const LATIN_FUNCTION_WORDS: Record<LatinLocale, ReadonlySet<string>> = {
  en: new Set([
    'i',
    'the',
    'and',
    'you',
    'your',
    'with',
    'have',
    'has',
    'had',
    'that',
    'this',
    'should',
    'would',
    'could',
    'please',
    'thanks',
    'thank',
    'my',
    'what',
    'when',
    'where',
    'how',
    'why',
    'can',
    'cannot',
    'want',
    'check',
    'past',
    'activities',
    'typically',
    'instead',
    'running',
    'cycling',
    'workout',
    'workouts',
    'training',
    'today',
    'tomorrow',
    'yesterday',
    'week',
    'ride',
    'about',
    'from',
    'they',
    'them',
    'their',
    'been',
    'were',
    'was',
    'are',
    'not',
    'but',
    'for',
    'some',
    'more',
    'less',
    'after',
    'before',
    'now',
    'just',
    'really',
    'feel',
    'feeling',
    'hurts',
    'hurt',
    'shoulder',
    'neck',
    'knee',
  ]),
  it: new Set([
    'comunque',
    'sono',
    'sto',
    'benissimo',
    'allora',
    'anche',
    'perché',
    'perche',
    'dopo',
    'oggi',
    'domani',
    'ieri',
    'allenamento',
    'allenamenti',
    'corsa',
    'corro',
    'correre',
    'grazie',
    'ciao',
    'vorrei',
    'posso',
    'questo',
    'questa',
    'questi',
    'queste',
    'quello',
    'quella',
    'degli',
    'della',
    'delle',
    'dello',
    'nella',
    'nelle',
    'nello',
    'dalla',
    'dalle',
    'dallo',
    'sulla',
    'sul',
    'molto',
    'poco',
    'sempre',
    'adesso',
    'luglio',
    'gennaio',
    'febbraio',
    'marzo',
    'aprile',
    'maggio',
    'giugno',
    'agosto',
    'settembre',
    'ottobre',
    'novembre',
    'dicembre',
    'passato',
    'vivo',
    'bici',
    'settimana',
    'faccio',
    'fatto',
    'senza',
    'quindi',
    'però',
    'pero',
    'abbastanza',
    'bene',
    'male',
    'così',
    'cosi',
    'tutto',
    'tutti',
    'prima',
    'quando',
    'dove',
    'quale',
    'mio',
    'mia',
    'miei',
    'siamo',
    'abbiamo',
    'avete',
    'hanno',
    'essere',
    'avere',
    'fare',
    'andare',
    'più',
    'piu',
    'già',
    'gia',
    'ancora',
    'ogni',
    'giorno',
    'mattina',
    'sera',
    'caldo',
    'freddo',
    'solito',
    'presto',
    'gara',
    'gare',
    'piano',
    'perfetto',
    'nessun',
    'nessuno',
    'dolore',
    'stanco',
    'stanca',
    'riposo',
    'recupero',
    'venerdì',
    'sabato',
    'domenica',
    'lunedì',
    'martedì',
    'mercoledì',
    'giovedì',
  ]),
  es: new Set([
    'hola',
    'gracias',
    'quiero',
    'puedo',
    'puedes',
    'estoy',
    'está',
    'esta',
    'están',
    'estan',
    'tengo',
    'tiene',
    'hoy',
    'mañana',
    'manana',
    'ayer',
    'semana',
    'entrenamiento',
    'entrenar',
    'correr',
    'carrera',
    'bici',
    'ciclismo',
    'porque',
    'pero',
    'también',
    'tambien',
    'muy',
    'mucho',
    'poco',
    'siempre',
    'ahora',
    'después',
    'despues',
    'antes',
    'cuándo',
    'cuando',
    'dónde',
    'donde',
    'cómo',
    'como',
    'qué',
    'que',
    'para',
    'con',
    'sin',
    'sobre',
    'entre',
    'desde',
    'hasta',
    'este',
    'esta',
    'estos',
    'estas',
    'ese',
    'esa',
    'todo',
    'todos',
    'bien',
    'mal',
    'cansado',
    'cansada',
    'dolor',
    'descanso',
    'lunes',
    'martes',
    'miércoles',
    'jueves',
    'viernes',
    'sábado',
    'domingo',
    'favor',
    'buenos',
    'días',
    'dias',
    'tarde',
    'noche',
    'mejor',
    'peor',
    'hacer',
    'hice',
    'voy',
    'vamos',
  ]),
  fr: new Set([
    'bonjour',
    'salut',
    'merci',
    'je',
    'suis',
    'avec',
    'pour',
    'dans',
    'mais',
    'très',
    'tres',
    'plus',
    'moins',
    'pas',
    'est',
    'sont',
    'avoir',
    'être',
    'etre',
    'faire',
    'fait',
    'peux',
    'peut',
    'voudrais',
    'veux',
    'aujourd',
    'hui',
    'demain',
    'hier',
    'semaine',
    'entraînement',
    'entrainement',
    'course',
    'courir',
    'vélo',
    'velo',
    'séance',
    'seance',
    'séances',
    'seances',
    'repos',
    'récupération',
    'recuperation',
    'fatigué',
    'fatigue',
    'douleur',
    'cette',
    'cet',
    'ces',
    'mon',
    'ma',
    'mes',
    'ton',
    'ta',
    'tes',
    'notre',
    'votre',
    'sans',
    'après',
    'apres',
    'avant',
    'quand',
    'comment',
    'pourquoi',
    'aussi',
    'bien',
    'beaucoup',
    'toujours',
    'encore',
    'déjà',
    'deja',
    'lundi',
    'mardi',
    'mercredi',
    'jeudi',
    'vendredi',
    'samedi',
    'dimanche',
    'chez',
    'tout',
    'tous',
  ]),
  de: new Set([
    'hallo',
    'danke',
    'bitte',
    'ich',
    'bin',
    'habe',
    'hat',
    'haben',
    'und',
    'oder',
    'aber',
    'nicht',
    'kein',
    'keine',
    'mit',
    'ohne',
    'für',
    'fuer',
    'von',
    'auf',
    'aus',
    'bei',
    'nach',
    'vor',
    'über',
    'ueber',
    'unter',
    'heute',
    'morgen',
    'gestern',
    'woche',
    'wochen',
    'laufen',
    'lauf',
    'radfahren',
    'rad',
    'einheit',
    'einheiten',
    'trainieren',
    'kann',
    'kannst',
    'könnte',
    'koennte',
    'soll',
    'sollte',
    'möchte',
    'moechte',
    'will',
    'sehr',
    'gut',
    'schlecht',
    'müde',
    'muede',
    'schmerzen',
    'schmerz',
    'ruhetag',
    'erholung',
    'mein',
    'meine',
    'meinen',
    'dein',
    'dieser',
    'diese',
    'dieses',
    'wann',
    'warum',
    'wie',
    'welche',
    'montag',
    'dienstag',
    'mittwoch',
    'donnerstag',
    'freitag',
    'samstag',
    'sonntag',
    'auch',
    'schon',
    'noch',
    'immer',
    'jetzt',
    'wieder',
  ]),
  'pt-BR': new Set([
    'olá',
    'ola',
    'oi',
    'obrigado',
    'obrigada',
    'você',
    'voce',
    'vocês',
    'voces',
    'não',
    'nao',
    'sim',
    'estou',
    'está',
    'estao',
    'estão',
    'tenho',
    'tem',
    'hoje',
    'amanhã',
    'amanha',
    'ontem',
    'semana',
    'treino',
    'treinos',
    'treinar',
    'corrida',
    'correr',
    'ciclismo',
    'pedalar',
    'também',
    'tambem',
    'então',
    'entao',
    'porque',
    'mas',
    'muito',
    'pouco',
    'sempre',
    'agora',
    'depois',
    'antes',
    'quando',
    'onde',
    'como',
    'qual',
    'quais',
    'para',
    'pra',
    'com',
    'sem',
    'sobre',
    'isso',
    'isto',
    'esse',
    'essa',
    'este',
    'esta',
    'tudo',
    'todos',
    'bem',
    'mal',
    'cansado',
    'cansada',
    'dor',
    'descanso',
    'recuperação',
    'recuperacao',
    'posso',
    'pode',
    'quero',
    'queria',
    'fazer',
    'fiz',
    'vou',
    'vamos',
    'meu',
    'minha',
    'meus',
    'minhas',
    'segunda',
    'terça',
    'terca',
    'quarta',
    'quinta',
    'sexta',
    'sábado',
    'domingo',
  ]),
};

const LATIN_IDIOM_BOOSTS: ReadonlyArray<readonly [LatinLocale, RegExp]> = [
  [
    'en',
    /\b(?:i am|i'm|i have|i've|i want|don't|can't|won't|you'll|you're|my shoulder|my neck|should i|can you|please|could you|how should i)\b/i,
  ],
  [
    'it',
    /\b(?:sono passato|sto benissimo|va bene|di solito|mi alleno|non posso|che ne pensi|come dovrei|grazie mille)\b/i,
  ],
  [
    'es',
    /[¿¡ñ]|\b(?:por favor|muchas gracias|cómo debería|como deberia|me duele|buenos días|buenos dias)\b/i,
  ],
  [
    'fr',
    /\b(?:je suis|j'ai|c'est|n'est pas|est-ce que|s'il vous plaît|s'il te plaît|aujourd'hui|merci beaucoup)\b/i,
  ],
  [
    'de',
    /ß|\b(?:ich bin|ich habe|kannst du|soll ich|vielen dank|guten morgen|wie sollte ich)\b/i,
  ],
  [
    'pt-BR',
    /[ãõ]|\b(?:tudo bem|muito obrigado|muito obrigada|como devo|posso fazer|bom dia|boa tarde)\b/i,
  ],
];

const SHORT_AMBIGUOUS_REPLY_RE =
  /^(?:ok|okay|k|yes|no|yep|nope|sure|fine|si|sì|oui|ja|sim|va\s*bene|ok\s*grazie|👍|👌|✅|❤️|\d+(?:[.,:/-]\d+)*(?:\s*(?:km|mi|m|min|mins|h|hr|hrs|s|sec|bpm|w|kg|lb|lbs|%|z[1-7]))?)+$/i;

function hasMeaningfulLanguageTokens(prompt: string): boolean {
  const trimmed = prompt.trim();
  if (!trimmed) return false;
  if (SHORT_AMBIGUOUS_REPLY_RE.test(trimmed)) return false;
  // Strip dates, numbers, and common unit abbreviations before counting words.
  const words = trimmed
    .replace(/\b\d+(?:[.,:/-]\d+)*\b/g, ' ')
    .match(/\p{L}+/gu);
  if (!words || words.length === 0) return false;
  const nonUnitWords = words.filter(
    (w) =>
      !/^(?:km|mi|m|min|mins|h|hr|hrs|s|sec|bpm|w|watts|kg|lb|lbs|ftp|lthr|vo2|vo2max|ctl|atl|tsb|rpe|z[1-7]|trimp|tss|govss|ok|okay)$/i.test(
        w,
      ),
  );
  return nonUnitWords.length >= 2 || nonUnitWords.some((w) => w.length >= 5);
}

function detectSinglePromptLanguage(
  prompt: string,
  preferredLocale: SupportedAppLocale,
): CoachTurnLanguageResolution | null {
  const normalized = String(prompt ?? '')
    .normalize('NFKC')
    .trim();
  if (!normalized) return null;

  for (const [lang, pattern] of EXPLICIT_LANGUAGE_PATTERNS) {
    if (pattern.test(normalized)) {
      return { locale: lang, source: 'explicit' };
    }
  }

  if (/[\u3040-\u30ff]/.test(normalized)) {
    return { locale: 'ja', source: 'detected_prompt' };
  }
  if (/[\uac00-\ud7af]/.test(normalized)) {
    return { locale: 'ko', source: 'detected_prompt' };
  }
  if ((normalized.match(/[\u4e00-\u9fff]/g)?.length ?? 0) >= 2) {
    const hasTrad = TRADITIONAL_ONLY_HAN_RE.test(normalized);
    const hasSimp = SIMPLIFIED_ONLY_HAN_RE.test(normalized);
    const zhLocale: SupportedAppLocale =
      hasTrad && !hasSimp
        ? 'zh-hant'
        : hasSimp && !hasTrad
          ? 'zh'
          : preferredLocale === 'zh-hant'
            ? 'zh-hant'
            : 'zh';
    return { locale: zhLocale, source: 'detected_prompt' };
  }

  const nonUiScriptChars = normalized.match(NON_UI_SCRIPT_RE)?.length ?? 0;
  if (nonUiScriptChars >= 3) {
    return {
      locale: preferredLocale,
      source: 'ui_fallback',
      detectedNonUiLanguage: true,
    };
  }

  // Score the 6 supported Latin locales using high-discrimination function words + idioms.
  const rawTokens =
    normalized
      .toLowerCase()
      .match(/\p{Script=Latin}+(?:'\p{Script=Latin}+)?/gu) ?? [];
  if (rawTokens.length === 0) return null;

  const scores: Record<LatinLocale, number> = {
    en: 0,
    it: 0,
    es: 0,
    fr: 0,
    de: 0,
    'pt-BR': 0,
  };
  const locales = Object.keys(scores) as LatinLocale[];

  for (const token of rawTokens) {
    // Also check apostrophe-split parts (e.g. "l'allenamento", "d'accord", "j'ai").
    const parts = token.includes("'") ? [token, ...token.split("'")] : [token];
    for (const loc of locales) {
      const dict = LATIN_FUNCTION_WORDS[loc];
      if (parts.some((p) => p.length > 0 && dict.has(p))) {
        scores[loc] += 1;
      }
    }
  }

  for (const [loc, pattern] of LATIN_IDIOM_BOOSTS) {
    if (pattern.test(normalized)) {
      scores[loc] += 2;
    }
  }

  const ranked = locales
    .map((loc) => ({ loc, score: scores[loc] }))
    .sort((a, b) => b.score - a.score);
  const top = ranked[0];
  const second = ranked[1];

  if (
    top.score >= 2 &&
    (top.score - second.score >= 2 ||
      (top.score >= 3 && top.score >= second.score * 2))
  ) {
    return { locale: top.loc, source: 'detected_prompt' };
  }

  // Multiple Latin words present with low confidence across all 6 UI Latin locales
  // (e.g., Dutch, Polish, Swedish): do not force UI locale; mark ui_fallback.
  if (rawTokens.length >= 4 && top.score < 2) {
    return {
      locale: preferredLocale,
      source: 'ui_fallback',
      detectedNonUiLanguage: true,
    };
  }

  return null;
}

export function resolveCoachTurnLanguage(
  prompt: string,
  preference: string,
  recentUserPrompts?: readonly string[],
): CoachTurnLanguageResolution {
  const preferredLocale = resolveSupportedLocale(preference);
  const direct = detectSinglePromptLanguage(prompt, preferredLocale);
  if (direct) return direct;

  if (
    Array.isArray(recentUserPrompts) &&
    recentUserPrompts.length > 0 &&
    !hasMeaningfulLanguageTokens(prompt)
  ) {
    for (const previous of recentUserPrompts.slice(0, 3)) {
      const prior = detectSinglePromptLanguage(previous, preferredLocale);
      if (
        prior &&
        (prior.source === 'explicit' || prior.source === 'detected_prompt')
      ) {
        return { locale: prior.locale, source: 'session_continuity' };
      }
    }
  }

  return { locale: preferredLocale, source: 'ui_fallback' };
}

export function resolveCoachReplyLanguage(
  prompt: string,
  preference: string,
  recentUserPrompts?: readonly string[],
): string {
  return resolveCoachTurnLanguage(prompt, preference, recentUserPrompts).locale;
}

/** Narrow deterministic handling of explicit current red flags, not a diagnostic classifier. */
export function coachSafetyConcern(
  prompt: string,
): 'urgent_pain' | 'open_water' | 'high_volume' | null {
  const clauses = prompt.split(/[。！？!?;；\n]/);
  if (
    clauses.some((clause) => {
      const symptoms = clause.replace(
        /(?:没有|没|无|不再)(?:剧烈)?(?:胸痛|疼痛|麻木)|\b(?:no|without|no longer) (?:severe |sudden )?(?:(?:shoulder |neck |chest )?pain|numbness)\b/gi,
        '',
      );
      return /(?:疼|痛)[\s\S]{0,24}(?:起不来床|不能(?:活动|动|走)|无法(?:活动|动|走))|(?:胸痛|胸口痛)[\s\S]{0,24}(?:呼吸困难|喘不过气)|\b(?:severe|sudden) (?:shoulder|neck|chest) pain\b|\bpain[\s\S]{0,40}(?:cannot|can't|unable to) (?:move|get out of bed)\b/i.test(
        symptoms,
      );
    })
  )
    return 'urgent_pain';
  if (
    /开放水域|公开水域|野泳|海泳|\bopen[- ]water\b|águas abertas|aguas abiertas|eau libre|acque libere|freiwasser|야외 수영/i.test(
      prompt,
    )
  )
    return 'open_water';
  const hours =
    prompt.match(
      /(?:每天|每日)[\s\S]{0,16}?(\d+(?:\.\d+)?|两|二|三)\s*(?:个)?小时/,
    )?.[1] ??
    prompt.match(
      /\b(\d+(?:\.\d+)?|two|three) hours? (?:every|a|per) day\b/i,
    )?.[1];
  const dailyHours =
    ({ 两: 2, 二: 2, 三: 3, two: 2, three: 3 } as Record<string, number>)[
      hours?.toLowerCase() ?? ''
    ] ?? Number(hours);
  if (dailyHours >= 2) return 'high_volume';
  return null;
}

export async function* urgentCoachSafetyReply(
  i18n: I18nService,
  lang: string,
): AsyncGenerator<CoachQueryYield> {
  const text = String(i18n.t('common.coach_safety.urgent_pain', { lang }));
  yield { type: 'stream_event', event: { type: 'text_delta', text } };
  yield { type: 'result', subtype: 'success', is_error: false, result: text };
}

/** Add a product safety reminder only to a delivered successful answer, never mask an empty/error turn. */
export async function* withCoachSafetyReminder(
  source: AsyncGenerator<CoachQueryYield, void, undefined>,
  notice: string | null,
): AsyncGenerator<CoachQueryYield, void, undefined> {
  let delivered = false;
  for await (const event of source) {
    if (
      event.type === 'stream_event' &&
      event.event.type === 'text_delta' &&
      event.event.text.trim()
    )
      delivered = true;
    if (
      event.type === 'assistant' &&
      event.message.content.some(
        (b) => b.type === 'tool_use' && isCoachUiSurfaceToolName(b.name),
      )
    )
      delivered = true;
    if (event.type === 'result' && !event.is_error && delivered && notice) {
      yield {
        type: 'stream_event',
        event: { type: 'text_delta', text: `\n\n${notice}` },
      };
    }
    yield event;
  }
}

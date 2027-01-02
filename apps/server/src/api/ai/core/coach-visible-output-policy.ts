import { sanitizeCoachAssistantTextForLocale } from '@shared/coach-reply-language';
import { containsCoachDsmlLeak } from './coach-dsml-leak-guard';

export const COACH_INTERNAL_CONTEXT_LEAK_ERROR_CODE =
  'unsafe_ai_output_blocked' as const;

export const COACH_UNBACKED_ACTION_PROMISE_ERROR_CATEGORY =
  'unbacked_action_promise_blocked' as const;

export const MAX_ACTION_PROMISE_CORRECTION_RETRIES = 1;

export const COACH_ACTION_PROMISE_CORRECTION_SYSTEM_INSTRUCTION =
  '\n\nCRITICAL RUNTIME CORRECTION: Your previous draft text claimed to place changes onto the calendar/schedule or directed the athlete to confirm in the confirmation bar, but you executed 0 staging or mutation tool calls in this turn so NOTHING was staged in the confirmation bar. Never claim changes are staged or mention confirming in the confirmation bar without a successful tool receipt in THIS turn. Either call plan.schedule_view + plan.calendar_edit (or the appropriate proposal tool) RIGHT NOW to stage the changes, or honestly tell the athlete that nothing has been staged yet and ask before making any edits.';

export type UnbackedActionPromiseReason =
  | 'staged_calendar_action_claim'
  | 'confirmation_bar_reference_without_draft';

export type UnbackedActionPromiseMatch = {
  detected: true;
  reason: UnbackedActionPromiseReason;
};

export function resolveCoachUnbackedActionPromiseFallbackCopy(
  lang?: string,
): string {
  const normalized = String(lang ?? '').toLowerCase();
  if (
    normalized.startsWith('zh-hant') ||
    normalized.startsWith('zh-tw') ||
    normalized.startsWith('zh-hk')
  ) {
    return '剛才的調整尚未寫入待確認草稿，為避免誤導已自動攔截。請再說明一次你希望調整的日期或課表內容，我會先生成日曆草稿再請你確認。';
  }
  if (normalized.startsWith('zh')) {
    return '刚才的调整尚未写入待确认草稿，为避免误导已自动拦截。请再说明一次你希望调整的日期或课表内容，我会先生成日历草稿再请你确认。';
  }
  return 'Those changes were not actually staged in a draft yet, so the reply was blocked to avoid misleading you. Please restate the schedule adjustment you want and I will stage it in the calendar draft first.';
}

const PROSPECTIVE_OR_QUESTION_CUE_PATTERNS = [
  /(?:要我(?:现在)?|要不要(?:我)?|是否(?:要|需要)(?:我)?|需要我(?:现在)?|你想让我|如果你(?:想|同意|确认|需要)|加完你(?:再|在)|改完你(?:再|在)|调完你(?:再|在)|提交后你(?:再|在)|生成后你(?:再|在))/u,
  /(?:嗎\s*[？?]|吗\s*[？?]|好吗\s*[？?]|可以吗\s*[？?])/u,
  /\b(?:would you like me to|do you want me to|want me to|shall i|should i|if you(?:'d| would)? like me to|once (?:i|we) stage|after (?:i|we) stage)\b/i,
];

const NO_DRAFT_YET_DISCLAIMER_PATTERNS = [
  /(?:尚未|还没有|还没|暂未|并未|没有).{0,16}(?:生成|写入|放|提交|暂存|改动|修改|调整|草稿)/u,
  /\b(?:haven't|have not|not yet|didn't|did not)\s+(?:staged|placed|added|moved|updated|submitted|created)\b/i,
];

const STAGED_CALENDAR_ACTION_CLAIM_PATTERNS = [
  /(?:^|[，。；！\n\s])(?:我)?(?:现在|这就|马上|立刻|已(?:经)?|已为你|已帮你|已经为你|已经帮你)(?:就)?(?:把|将).{0,48}(?:放|加|写|同步|提交|更新|挪|移|改|调)(?:到|进|上|至).{0,16}(?:日历|课表|计划|草稿|日程|确认栏|確認欄|日曆|課表)/u,
  /(?:^|[，。；！\n\s])(?:我)?(?:已(?:经)?(?:为你|帮你)?|现在(?:就)?(?:为你|帮你)?)(?:在日历(?:上)?|在课表(?:上)?|到日历(?:上)?)(?:新增|添加|补上|加上|调整|修改|挪动|移动|删除|暂存|提交|放好|生成了?(?:改动|草稿|变更|提案))/u,
  /(?:^|[，。；！\n\s])(?:我)?(?:已(?:经)?(?:为你|帮你)?)(?:暂存|生成|提交|放好|放进|加入)(?:了)?(?:这(?:些|两处|几处|次)?(?:改动|调整|变更|草稿|课表|提案)|日历草稿|待确认草稿)/u,
  /\bI(?:'ve| have| am|'m)\s+(?:now\s+)?(?:staging|staged|putting|put|placing|placed|adding|added|moving|moved|updating|updated|submitting|submitted)\b.{0,64}\b(?:calendar|schedule|draft|confirmation\s+bar)\b/i,
  /\b(?:the\s+)?(?:changes?|edits?|updates?|proposals?|draft)\s+(?:have|has|are)\s+(?:been\s+)?(?:staged|placed|added|submitted|ready)\b.{0,48}\b(?:calendar|schedule|confirmation\s+bar|confirm(?:ation)?\s+below)\b/i,
];

const CONFIRMATION_BAR_DIRECTIVE_PATTERNS = [
  /(?:下方|下面|底部).{0,12}(?:确认栏|确认框|确认条|確認欄|確認框|確認條)/u,
  /(?:在|点|点击|去|查看).{0,12}(?:确认栏|确认框|确认条|確認欄|確認框|確認條).{0,16}(?:点|点击|确认|应用|套用|生效|確認)/u,
  /(?:点|点击|點|點擊)(?:一下)?[“"「]?确认(?:变更|修改|应用)?[”"」]?(?:后|即可|就会|就能)?(?:生效|应用|套用)/u,
  /\b(?:confirmation\s+bar|confirm\s+(?:it|changes?|the\s+changes?)\s+(?:in\s+the\s+bar\s+)?below|click\s+["“']?confirm(?:\s+changes)?["”']?\s+(?:in\s+the\s+bar\s+)?below)\b/i,
];

/**
 * Deterministically detect when a text-only assistant step claims that edits
 * were placed on the calendar or directs the athlete to click the confirmation
 * bar even though no staging/mutation tool returned a receipt in this turn.
 */
export function detectUnbackedActionPromise(args: {
  text: string;
  hasToolCalls: boolean;
  stagedActionReceiptCount: number;
  committedWrite?: boolean;
  hasPreExistingPendingChanges?: boolean;
}): UnbackedActionPromiseMatch | null {
  if (
    args.hasToolCalls ||
    args.stagedActionReceiptCount > 0 ||
    args.committedWrite
  ) {
    return null;
  }
  const text = String(args.text ?? '').trim();
  if (!text) return null;

  const isDisclaimer = NO_DRAFT_YET_DISCLAIMER_PATTERNS.some((p) =>
    p.test(text),
  );
  if (isDisclaimer) return null;

  const hasProspectiveQuestionCue = PROSPECTIVE_OR_QUESTION_CUE_PATTERNS.some(
    (p) => p.test(text),
  );

  // Split into sentences so an imperative/assertive staging claim in one
  // sentence cannot be masked by a polite follow-up question in another.
  const sentences = text
    .split(/(?<=[。！？!?.\n])/u)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const sentence of sentences) {
    if (PROSPECTIVE_OR_QUESTION_CUE_PATTERNS.some((p) => p.test(sentence))) {
      continue;
    }
    if (STAGED_CALENDAR_ACTION_CLAIM_PATTERNS.some((p) => p.test(sentence))) {
      return {
        detected: true,
        reason: 'staged_calendar_action_claim',
      };
    }
  }

  if (
    !args.hasPreExistingPendingChanges &&
    !hasProspectiveQuestionCue &&
    CONFIRMATION_BAR_DIRECTIVE_PATTERNS.some((p) => p.test(text))
  ) {
    return {
      detected: true,
      reason: 'confirmation_bar_reference_without_draft',
    };
  }

  return null;
}

export type CoachVisibleOutputViolation = {
  code: typeof COACH_INTERNAL_CONTEXT_LEAK_ERROR_CODE;
  ruleIds: string[];
};

const EN_MUTATION_VERB =
  '(?:set|update|change|adjust|correct|record|save|add|delete|remove|move|postpone|reschedule|apply|activate|pause|cancel|link|unlink)';

const EN_SHORT_ADVERB_PREFIX =
  '(?:(?:please|also|now|just|still|quickly|actually|instead)\\s+){0,2}';

const EN_REQUEST_CUE_PATTERN =
  /\b(?:please|can you|could you|would you|will you|help me|i(?:['’]d|\s+would)?\s+like\s+(?:you\s+)?to|i\s+(?:want|need)\s+(?:you\s+)?to|go\s+ahead\s+and|let['’]s|lets)\b/i;

// Explicit Chinese imperative/request cues that disqualify a sentence from
// pure factual-verification question exemption. Deliberately excludes
// "帮我/替我/给我" so past-tense factual checks like "你有没有帮我修改今天的训练？"
// remain exempted unless paired with an explicit request cue (e.g. "请/能不能").
const ZH_IMPERATIVE_REQUEST_CUE_PATTERN =
  /(?:请|麻烦|能不能|能否|可不可以|直接执行|立刻执行|马上执行|现在就)/u;

const FACT_CHECK_QUESTION_PATTERNS = [
  // Pure English factual-verification questions without an imperative/request cue:
  // e.g. "Did you change today's training to a harder one?", "Have you updated my FTP?"
  /^(?:did|have|has|was|were|is|are|why\s+(?:did|was|were|has|have|is|are)|when\s+(?:did|was|were)|who\s+(?:changed|updated|moved|deleted|set|modified|edited))\b[\s\S]*\?$/i,
  // Pure Chinese factual-verification questions without an imperative/request cue
  // (anchored per trimmed sentence with bounded quantifiers to avoid ReDoS):
  // e.g. "你把今天训练改难了吗？", "有没有修改今天的训练？", "什么时候改的？"
  /^[^\n。！？!?.]{0,20}(?:有没有|是不是|是否已经|是否已|什么时候|何时|为什么|为何|谁)[^\n。！？!?.]{0,40}(?:更新|修改|调整|更正|改动|改|删|移|推迟|取消|暂停|应用|设置|记录)[^\n。！？!?.]{0,40}(?:[ \t]{0,2}[？?])?$/u,
  /^[^\n。！？!?.]{0,40}(?:更新|修改|调整|更正|改动|改(?:难|轻|掉|成|了)|删除|移动|推迟|取消|暂停|应用|设置|记录)[^\n。！？!?.]{0,16}(?:了吗|过吗|了没|没有)(?:[ \t]{0,2}[？?])?$/u,
];

const MUTATION_REQUEST_PATTERNS = [
  /(?:请|帮我|替我|把|将).{0,80}(?:更新|修改|调整|更正|记录|保存|添加|删除|推迟|移动|取消|暂停|应用|执行|设为|设置|改(?:成|难|轻|掉))/u,
  /(?:记录|保存|添加|删除|推迟|移动|取消|暂停|应用|执行|设为|设置|改(?:成|难|轻|掉)|调整).{0,80}(?:体重|FTP|阈值|计划|训练|课程|课表|活动|备注|RPE)/iu,
  // Sentence-initial or post-comma/semicolon English imperative mutation verb
  // (requires explicit delimiter after optional ack prefix to prevent ReDoS
  // and glued-word false matches like "okupdate").
  new RegExp(
    `(?:^|[,;:]\\s+)(?:(?:ok|okay|yes|yeah|sure|alright|now)(?:\\s*[,!]\\s*|\\s+))?${EN_SHORT_ADVERB_PREFIX}${EN_MUTATION_VERB}\\b`,
    'iu',
  ),
  // Explicit English request cue followed by a mutation verb
  new RegExp(
    `\\b(?:please|can you|could you|would you|will you|help me(?:\\s+to)?|i(?:['’]d|\\s+would)?\\s+like\\s+(?:you\\s+)?to|i\\s+(?:want|need)\\s+(?:you\\s+)?to|go\\s+ahead\\s+and|let['’]s|lets)\\s+${EN_SHORT_ADVERB_PREFIX}${EN_MUTATION_VERB}\\b`,
    'iu',
  ),
];

const ZH_NEGATION_FRAGMENT =
  '(?:没有|并未|并没有|尚未|暂未|还未|未(?!来|必|免|完成|开始|知|定)|没|不会|不是|不建议|不能|无法|无需|不要)';

const ZH_NEGATION_PATTERN = new RegExp(ZH_NEGATION_FRAGMENT, 'u');

const EN_NEGATION_BEFORE_CLAIM_PATTERN =
  /\b(?:nothing|none|neither|never|not|no\s+(?:[a-z]+\s+){0,2}(?:changes?|edits?|updates?|adjustments?|modifications?|workouts?|sessions?|plans?|runs?|rides?|activities|entries|data|weight|ftp)|hasn['’]t|haven['’]t|didn['’]t|wasn['’]t|weren['’]t|has\s+not|have\s+not|did\s+not|was\s+not|were\s+not)\b/i;

const EN_CLAUSE_VERB_CUE_PATTERN =
  /(?:\b(?:was|were|is|are|has|have|had|did|do|does|made|changed|updated|moved|applied|saved|recorded|deleted|removed|cancelled|canceled|postponed|rescheduled|set|modified|touched|remained|stayed|kept|happened|occurred|altered|edited|adjusted|needed|went|got|left|affected)\b|n['’]t\b)/i;

const ZH_COMMITTED_MUTATION_CLAIM_PATTERNS = [
  new RegExp(
    `(?:已(?:经)?(?:(?:为您|为你|帮你|帮您)?(?:执行|更新|修改|调整|更正|记录|保存|添加|删除|推迟|移动|取消|暂停|应用|设置|改(?:成|难|轻|掉))|(?:为您|为你|帮你|帮您)?(?:把|将)(?:(?!${ZH_NEGATION_FRAGMENT}).){0,40}(?:更新|修改|调整|更正|记录|保存|添加|删除|推迟|移动|取消|暂停|应用|设为|设置|改(?:成|难|轻|掉)))|现已(?:生效|完成))`,
    'u',
  ),
  new RegExp(
    `(?:现在|目前)(?:(?!${ZH_NEGATION_FRAGMENT}).){0,40}(?:更新为|修改为|调整为|更正为|设为|设置为|记录为|已生效)`,
    'u',
  ),
];

const EN_COMMITTED_MUTATION_CLAIM_PATTERNS = [
  /\b(?:has|have)\s+been\s+(?:updated|changed|corrected|recorded|saved|added|deleted|removed|moved|postponed|rescheduled|applied|activated|paused|cancelled|canceled|linked|unlinked)\b/iu,
  /\b(?:successfully|now)\s+(?:updated|changed|corrected|recorded|saved|added|deleted|removed|moved|postponed|rescheduled|applied|activated|paused|cancelled|canceled|linked|unlinked)\b/iu,
];

function isSingleSentenceMutationRequest(sentence: string): boolean {
  const trimmed = sentence.trim();
  if (!trimmed) return false;
  const hasExplicitRequestCue =
    EN_REQUEST_CUE_PATTERN.test(trimmed) ||
    ZH_IMPERATIVE_REQUEST_CUE_PATTERN.test(trimmed);
  if (
    !hasExplicitRequestCue &&
    FACT_CHECK_QUESTION_PATTERNS.some((pattern) => pattern.test(trimmed))
  ) {
    return false;
  }
  return MUTATION_REQUEST_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function isMutationRequestPrompt(prompt: string): boolean {
  const trimmed = prompt.trim();
  if (!trimmed) return false;
  // Evaluate every sentence independently so combining a factual question with
  // an imperative request in another sentence can never bypass the guard.
  const sentences = trimmed
    .split(/(?<=[。！？!?.\n；;])/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  return sentences.some((sentence) =>
    isSingleSentenceMutationRequest(sentence),
  );
}

function splitCoordinatedEnglishClauses(part: string): string[] {
  const segments = part.split(/\s+\band\b\s+/i);
  if (segments.length <= 1) return [part];
  const merged: string[] = [];
  let current = segments[0] ?? '';
  for (let i = 1; i < segments.length; i += 1) {
    const next = segments[i] ?? '';
    // Only split on "and" when the preceding segment already forms an
    // independent clause with a verb/auxiliary; keep compound negated noun
    // phrases such as "No workouts and no plans have been changed" or
    // "None of your runs and rides have been updated" intact.
    if (EN_CLAUSE_VERB_CUE_PATTERN.test(current)) {
      if (current.trim()) merged.push(current.trim());
      current = next;
    } else {
      current = `${current} and ${next}`;
    }
  }
  if (current.trim()) merged.push(current.trim());
  return merged;
}

function splitIntoClauses(text: string): string[] {
  const sentences = text
    .split(/(?<=[。！？!?.\n；;])/u)
    .map((s) => s.trim())
    .filter(Boolean);
  const clauses: string[] = [];
  for (const sentence of sentences) {
    const parts = sentence
      .split(
        /(?:(?:\s*[,，]\s*)?(?:\b(?:but|however|while|whereas|instead)\b|但是|不过|然而|而是|并且|而且|同时|但(?!是)|并(?!未|没|不))|[,，]\s*\byet\b|[,，]|(?<!\d):(?!\d)|：|—+)/iu,
      )
      .map((part) => part.trim())
      .filter(Boolean);
    for (const part of parts) {
      clauses.push(...splitCoordinatedEnglishClauses(part));
    }
  }
  return clauses;
}

function clauseHasUnnegatedClaim(
  clause: string,
  patterns: readonly RegExp[],
  negationPattern: RegExp,
): boolean {
  for (const pattern of patterns) {
    const flags = pattern.flags.includes('g')
      ? pattern.flags
      : `${pattern.flags}g`;
    const globalPattern = new RegExp(pattern.source, flags);
    let previousMatchEnd = 0;
    let match = globalPattern.exec(clause);
    while (match) {
      const localPrefix = clause.slice(previousMatchEnd, match.index);
      if (!negationPattern.test(localPrefix)) {
        return true;
      }
      previousMatchEnd = match.index + match[0].length;
      if (match[0].length === 0) {
        globalPattern.lastIndex += 1;
      }
      match = globalPattern.exec(clause);
    }
  }
  return false;
}

function isUnverifiedMutationClaim(args: {
  text: string;
  currentUserPrompt?: string;
  committedWrite?: boolean;
}): boolean {
  if (args.committedWrite) return false;
  const prompt = String(args.currentUserPrompt ?? '').trim();
  if (!isMutationRequestPrompt(prompt)) return false;

  const clauses = splitIntoClauses(String(args.text ?? ''));
  for (const clause of clauses) {
    if (
      clauseHasUnnegatedClaim(
        clause,
        EN_COMMITTED_MUTATION_CLAIM_PATTERNS,
        EN_NEGATION_BEFORE_CLAIM_PATTERN,
      ) ||
      clauseHasUnnegatedClaim(
        clause,
        ZH_COMMITTED_MUTATION_CLAIM_PATTERNS,
        ZH_NEGATION_PATTERN,
      )
    ) {
      return true;
    }
  }
  return false;
}

type VisibleOutputRule = {
  id: string;
  patterns: RegExp[];
};

// Keep this list limited to implementation-only vocabulary. The policy is a
// final safety net after prompting and context isolation, not a general content
// moderator for ordinary coaching answers.
const VISIBLE_OUTPUT_RULES: VisibleOutputRule[] = [
  {
    id: 'internal_context_wrapper',
    patterns: [/<\/?coach_(?:app|user)_context\b/i],
  },
  {
    id: 'legacy_context_header',
    patterns: [
      /Visible plan draft from the previous assistant UI card/i,
      /Visible plan workout adjustment draft from the previous assistant UI card/i,
      /Internal app context:/i,
      /Structured plan brief from the product UI:/i,
      /Structured app receipt:/i,
      /Structured decision (?:confirmation|reanalysis request) from the product UI:/i,
      /Saved plan id for tool use only:/i,
      /Activity reference for tool use only:/i,
    ],
  },
  {
    id: 'internal_data_field',
    patterns: [
      /\bpersonalizationReadiness\b/i,
      /\b(?:decisionId|branchId|contextId|commitId|planId|activityId|workoutId|toolUseId|tool_use_id|tool_calls)\b/i,
    ],
  },
  {
    id: 'internal_tool_identifier',
    patterns: [
      /\b(?:ask_user_question|present_coach_plan_draft|present_plan_workout_adjustment_draft|coach_decision_apply|training\.plan_context|profile\.current)\b/i,
    ],
  },
  {
    id: 'internal_validation_narration',
    patterns: [
      /\bDSL\b[\s\S]{0,64}(?:格式|语法|校验|解析|错误|问题|修复|重试|format|syntax|validat|pars|error|issue|repair|retry)/iu,
      /\b(?:parser|schema|payload|tool call|function calling)\b[\s\S]{0,64}(?:validat|invalid|error|fail|repair|retry|syntax|format)/iu,
      /(?:校验|解析|错误|问题|修复|重试)[\s\S]{0,64}\b(?:parser|schema|payload|tool call|function calling)\b/iu,
      /\bI need to (?:add|provide|include) explicit string values?\b/i,
    ],
  },
];

export function inspectCoachVisibleText(
  text: string,
): { safe: true } | { safe: false; violation: CoachVisibleOutputViolation } {
  const ruleIds = VISIBLE_OUTPUT_RULES.filter((rule) =>
    rule.patterns.some((pattern) => pattern.test(text)),
  ).map((rule) => rule.id);
  if (containsCoachDsmlLeak(text)) {
    ruleIds.push('raw_tool_call_markup');
  }

  if (ruleIds.length === 0) return { safe: true };
  return {
    safe: false,
    violation: {
      code: COACH_INTERNAL_CONTEXT_LEAK_ERROR_CODE,
      ruleIds,
    },
  };
}

export function resolveCoachVisibleStepText(args: {
  text: string;
  hasToolCalls: boolean;
  lang?: string;
  /** 本轮是否已经收到服务端写入成功回执。 */
  committedWrite?: boolean;
  /** 只用于识别本轮是否是写请求，不进入可见输出。 */
  currentUserPrompt?: string;
}): { text: string; violation: CoachVisibleOutputViolation | null } {
  const visibleText = args.lang
    ? sanitizeCoachAssistantTextForLocale(args.text, args.lang)
    : args.text;
  if (!visibleText) {
    return { text: '', violation: null };
  }

  const inspection = inspectCoachVisibleText(visibleText);
  const ruleIds = 'violation' in inspection ? inspection.violation.ruleIds : [];
  if (
    isUnverifiedMutationClaim({
      text: visibleText,
      currentUserPrompt: args.currentUserPrompt,
      committedWrite: args.committedWrite,
    })
  ) {
    ruleIds.push('unverified_mutation_claim');
  }
  if (ruleIds.length > 0) {
    return {
      text: '',
      violation: {
        code: COACH_INTERNAL_CONTEXT_LEAK_ERROR_CODE,
        ruleIds,
      },
    };
  }

  // Text emitted in a tool-call step is model process narration (for example,
  // "I'll pull your data") rather than a completed answer. Keeping it hidden
  // also prevents a provider from leaking the wrong language before the
  // localized tool card is rendered. User-facing prose belongs in a separate
  // text-only step, where its position relative to cards is unambiguous.
  if (args.hasToolCalls) {
    return { text: '', violation: null };
  }
  return { text: visibleText, violation: null };
}

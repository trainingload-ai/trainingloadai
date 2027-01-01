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

const MUTATION_REQUEST_PATTERNS = [
  /(?:请|帮我|替我|把|将).{0,80}(?:更新|修改|更正|记录|保存|添加|删除|推迟|移动|取消|暂停|应用|执行|设为|设置|改成)/u,
  /(?:记录|保存|添加|删除|推迟|移动|取消|暂停|应用|执行|设为|设置|改成).{0,80}(?:体重|FTP|阈值|计划|训练|课程|活动|备注|RPE)/iu,
  /\b(?:set|update|change|correct|record|save|add|delete|remove|move|postpone|reschedule|apply|activate|pause|cancel|link|unlink)\b/iu,
];

const COMMITTED_MUTATION_CLAIM_PATTERNS = [
  /(?:^|[\s，。；：])(?:已(?:经)?(?:执行|更新|修改|更正|记录|保存|添加|删除|推迟|移动|取消|暂停|应用|设置)|现已(?:生效|完成))/u,
  /(?:现在|目前).{0,40}(?:更新为|修改为|更正为|设为|设置为|记录为|已生效)/u,
  /\b(?:has|have) been (?:updated|changed|corrected|recorded|saved|added|deleted|removed|moved|postponed|rescheduled|applied|activated|paused|cancelled|canceled|linked|unlinked)\b/iu,
  /\b(?:successfully|now) (?:updated|changed|corrected|recorded|saved|added|deleted|removed|moved|postponed|rescheduled|applied|activated|paused|cancelled|canceled|linked|unlinked)\b/iu,
];

function isUnverifiedMutationClaim(args: {
  text: string;
  currentUserPrompt?: string;
  committedWrite?: boolean;
}): boolean {
  if (args.committedWrite) return false;
  const prompt = String(args.currentUserPrompt ?? '').trim();
  if (!MUTATION_REQUEST_PATTERNS.some((pattern) => pattern.test(prompt)))
    return false;
  return COMMITTED_MUTATION_CLAIM_PATTERNS.some((pattern) =>
    pattern.test(args.text),
  );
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

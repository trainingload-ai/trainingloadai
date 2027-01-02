import { sanitizeCoachAssistantTextForLocale } from '@shared/coach-reply-language';
import { containsCoachDsmlLeak } from './coach-dsml-leak-guard';

export const COACH_INTERNAL_CONTEXT_LEAK_ERROR_CODE =
  'unsafe_ai_output_blocked' as const;

export const COACH_UNBACKED_ACTION_PROMISE_ERROR_CATEGORY =
  'unbacked_action_promise_blocked' as const;

export const MAX_ACTION_PROMISE_CORRECTION_RETRIES = 1;

export const COACH_ACTION_PROMISE_CORRECTION_SYSTEM_INSTRUCTION =
  '\n\nCRITICAL RUNTIME CORRECTION: Your previous draft text claimed that a change was logged, saved, updated, or placed onto the calendar/schedule, promised a background fix, or directed the athlete to confirm in the confirmation bar, but you executed 0 staging or mutation tool calls in this turn so NOTHING was written or staged. Never claim changes were saved/logged/staged or tell the athlete there is nothing for them to do without a successful tool receipt in THIS turn. Either call plan.schedule_view + plan.calendar_edit (or the appropriate proposal/logging tool) RIGHT NOW to execute or stage the changes, or honestly tell the athlete that nothing has been changed or staged yet.';

export const COACH_ACTION_PROMISE_DELIVERY_ONLY_CORRECTION_SYSTEM_INSTRUCTION =
  '\n\nCRITICAL RUNTIME CORRECTION (DELIVERY-ONLY): Tools are unavailable in this final delivery step, and you executed 0 staging or mutation tool calls in this turn so NOTHING was written, logged, updated, or staged. You MUST NOT claim any change was saved, logged, updated, or placed onto the calendar/schedule, MUST NOT promise a background fix, and MUST NOT direct the athlete to confirm in the confirmation bar. Honestly state that no changes have been saved or staged yet and ask the athlete to confirm the exact details so you can apply or stage them in the next turn.';

export type UnbackedActionPromiseReason =
  | 'staged_calendar_action_claim'
  | 'confirmation_bar_reference_without_draft'
  | 'unbacked_mutation_completion_claim'
  | 'unilateral_background_action_promise';

export type UnbackedActionPromiseMatch = {
  detected: true;
  reason: UnbackedActionPromiseReason;
};

export function resolveCoachUnbackedActionPromiseFallbackCopy(
  lang?: string,
  reason?: UnbackedActionPromiseReason,
  options?: { deliveryOnly?: boolean },
): string {
  const normalized = String(lang ?? '').toLowerCase();
  const useHonestFailureCopy =
    Boolean(options?.deliveryOnly) ||
    reason === 'unbacked_mutation_completion_claim' ||
    reason === 'unilateral_background_action_promise';

  if (useHonestFailureCopy) {
    if (
      normalized.startsWith('zh-hant') ||
      normalized.startsWith('zh-tw') ||
      normalized.startsWith('zh-hk')
    ) {
      return '剛才的修改未能完成提交，你的檔案、體能指標、活動記錄和課表目前均未被修改。為避免誤導已自動攔截原回覆，請確認具體資訊後重試。';
    }
    if (normalized.startsWith('zh')) {
      return '刚才的修改未能完成提交，你的档案、体能指标、活动记录和课表目前均未被修改。为避免误导已自动拦截原回复，请确认具体信息后重试。';
    }
    return 'I could not complete or submit that change, so your profile, metrics, activities, and schedule have NOT been modified. Please confirm the exact details you want updated and try again.';
  }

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

const ZH_NEGATION_FRAGMENT =
  '(?:没有|并未|并没有|尚未|暂未|还未|未(?!来|必|免|完成|开始|知|定)|没|不会|不是|不建议|不能|无法|无需|不要)';

const ZH_NEGATION_PATTERN = new RegExp(ZH_NEGATION_FRAGMENT, 'u');

const ZH_ACTIVE_GAP_NEGATION = `${ZH_NEGATION_FRAGMENT}|不需要|不用`;

const ZH_ACTIVE_PRE_VERB_EXCLUSION = `${ZH_ACTIVE_GAP_NEGATION}|看|查|读|核对|检查|发现|了解|收到|获取|分析|你|您`;

const ZH_BENEFICIARY_FRAGMENT = '(?:为你|为您|帮你|帮您|替你|替您|给你|给您)';

const EN_NEGATION_BEFORE_CLAIM_PATTERN =
  /\b(?:nothing|none|neither|never|not|no\s+(?:[a-z]+\s+){0,2}(?:changes?|edits?|updates?|adjustments?|modifications?|workouts?|sessions?|plans?|runs?|rides?|activities|entries|data|weight|ftp|drafts?|proposals?)|hasn['’]t|haven['’]t|didn['’]t|wasn['’]t|weren['’]t|has\s+not|have\s+not|did\s+not|was\s+not|were\s+not)\b/i;

const EN_NEGATION_BEFORE_STAGED_CLAIM_PATTERN = new RegExp(
  `${EN_NEGATION_BEFORE_CLAIM_PATTERN.source}|\\bno\\s*$`,
  'i',
);

// Conditional clauses that frame a subsequent promise or confirmation-bar
// explanation within the same sentence (strictly forward-only; never allows a
// trailing question to excuse an earlier assertive claim).
const LEADING_CONDITIONAL_CONFIRMATION_PATTERNS = [
  /(?:^(?:你|您)?(?:确认|同意)后|如果你(?:想|同意|确认|需要|愿意|觉得可以)|如果没问题|只要你(?:确认|同意)|加完你(?:再|在)|改完你(?:再|在)|调完你(?:再|在)|提交后你(?:再|在)|生成后你(?:再|在))/u,
  /\b(?:(?:if|when|once)\s+you\s+(?:confirm|agree|want|let\s+me\s+know|tell\s+me|are\s+ready|approve)|if\s+you(?:['’]d|\s+would)?\s+like(?:\s+me\s+to)?|(?:once|after)\s+(?:i|we)\s+stage|(?:once|after)\s+you\s+confirm)\b/i,
];

// Question or offer cues scoped strictly to their own clause.
const CLAUSE_QUESTION_OR_OFFER_CUE_PATTERNS = [
  /(?:要我(?:现在)?|要不要(?:我)?|是否(?:要|需要)(?:我)?|需要我(?:现在)?|你想让我)/u,
  /(?:嗎\s*[？?]|吗\s*[？?]|好吗\s*[？?]|可以吗\s*[？?])/u,
  /\b(?:would you like me to|do you want me to|want me to|shall i|should i|can i|could i)\b/i,
];

const NO_DRAFT_YET_DISCLAIMER_PATTERNS = [
  /(?:尚未|还没有|还没|暂未|并未|没有|无(?!氧|论|疑|限|痛|伤|碍|忧)(?:任何)?)[^\n。！？!?.；;，,]{0,16}(?:生成|写入|放|提交|暂存|改动|修改|调整|草稿|记录|保存|更新|更正|变更|提案|待确认|内容)/u,
  /\b(?:haven['’]t|have not|not yet|didn['’]t|did not)\s+(?:staged|placed|added|moved|updated|submitted|created|logged|recorded|saved|changed|corrected|set|applied)\b/i,
  /\bno\s+(?:[a-z]+\s+){0,2}(?:changes?|edits?|updates?|proposals?|drafts?)\s+(?:have|has|are|is)\s+(?:been\s+)?(?:staged|placed|added|submitted|ready)\b/i,
];

const ZH_STAGED_CALENDAR_ACTION_CLAIM_PATTERNS = [
  /(?:^|[，。；！\n\s])(?:我)?(?:现在|这就|马上|立刻|已(?:经)?)(?:就)?(?:为你|为您|帮你|帮您|替你|替您|给你|给您)?(?:把|将)[^\n。！？!?.；;]{0,48}(?:放|加|写|同步|提交|更新|挪|移|改|调)(?:到|进|上|至)[^\n。！？!?.；;]{0,16}(?:日历|课表|计划|草稿|日程|确认栏|確認欄|日曆|課表)/u,
  /(?:^|[，。；！\n\s])(?:我)?(?:已(?:经)?(?:为你|为您|帮你|帮您|替你|替您|给你|给您)?|现在(?:就)?(?:为你|为您|帮你|帮您|替你|替您|给你|给您)?)(?:在日历(?:上)?|在课表(?:上)?|到日历(?:上)?)(?:新增|添加|补上|加上|调整|修改|挪动|移动|删除|暂存|提交|放好|生成了?(?:改动|草稿|变更|提案))/u,
  /(?:^|[，。；！\n\s])(?:我)?(?:已(?:经)?(?:为你|为您|帮你|帮您|替你|替您|给你|给您)?)(?:暂存|生成|提交|放好|放进|加入)(?:了)?(?:这(?:些|两处|几处|次)?(?:改动|调整|变更|草稿|课表|提案)|日历草稿|待确认草稿)/u,
];

const EN_STAGED_CALENDAR_ACTION_CLAIM_PATTERNS = [
  /\bI(?:['’]ve|\s+have|\s+am|['’]m)\s+(?:now\s+)?(?:staging|staged|putting|put|placing|placed|adding|added|moving|moved|updating|updated|submitting|submitted)\b[^\n.!?;]{0,64}\b(?:calendar|schedule|draft|confirmation\s+bar)\b/i,
  /\b(?:the\s+)?(?:changes?|edits?|updates?|proposals?|drafts?)\s+(?:have|has|are|is)\s+(?:been\s+)?(?:staged|placed|added|submitted|ready)\b[^\n.!?;]{0,48}\b(?:calendar|schedule|confirmation\s+bar|confirm(?:ation)?\s+below)\b/i,
];

const EN_ACTIVE_MUTATION_COMPLETION_CLAIM_PATTERNS = [
  /\bI(?:['’]ve|\s+have)?\s+(?:just\s+|now\s+|already\s+)?(?:logged|recorded|saved|updated|changed|corrected|set|applied)\b[^\n.!?;]{0,64}\b(?:rpe|ride|run|swim|workout|session|activity|profile|ftp|cp|lthr|max\s*hr|hrmax|resting\s*hr|metric|weight|threshold|zones?|calendar|schedule|plan)\b/i,
];

const ZH_FIRST_PERSON_OR_BENEFICIARY_COMPLETION_PREFIX = `(?:(?:^|[，。；！\\n\\s])我(?:已(?:经)?|刚刚?(?!才))(?:${ZH_BENEFICIARY_FRAGMENT})?|(?:^|[，。；！\\n\\s])(?:已(?:经)?|刚刚?(?!才))${ZH_BENEFICIARY_FRAGMENT})`;

const ZH_ACTIVE_MUTATION_COMPLETION_CLAIM_PATTERNS = [
  new RegExp(
    `${ZH_FIRST_PERSON_OR_BENEFICIARY_COMPLETION_PREFIX}(?:把|将)?(?:(?!${ZH_ACTIVE_PRE_VERB_EXCLUSION})[^\\n。！？!?.；;，,]){0,20}(?:记录|保存|更新|更正|修改|设(?:成|为|置)|调整|写入)(?:了)?(?:(?!${ZH_ACTIVE_GAP_NEGATION})[^\\n。！？!?.；;，,]){0,32}(?:RPE|骑行|跑步|游泳|训练|活动|档案|资料|最大心率|静息心率|心率|FTP|CP|LTHR|阈值|体重|指标|区间|课表|日历|计划)`,
    'iu',
  ),
  new RegExp(
    `${ZH_FIRST_PERSON_OR_BENEFICIARY_COMPLETION_PREFIX}(?:把|将)(?:(?!${ZH_ACTIVE_GAP_NEGATION})[^\\n。！？!?.；;，,]){0,32}(?:RPE|骑行|跑步|游泳|训练|活动|档案|资料|最大心率|静息心率|心率|FTP|CP|LTHR|阈值|体重|指标|区间|课表|日历|计划)(?:(?!${ZH_ACTIVE_GAP_NEGATION})[^\\n。！？!?.；;，,]){0,20}(?:记录|保存|更新|更正|修改|设(?:成|为|置)|调整|写入|改(?:成|为|掉|好|正|难|轻))`,
    'iu',
  ),
];

const EN_UNILATERAL_PROMISE_PATTERNS = [
  /\bI(?:['’]ll|\s+will)\s+(?:get\s+(?:that|it|this)\s+(?:corrected|updated|fixed|saved|changed|logged|recorded|applied)|(?:go\s+ahead\s+and\s+)?(?:update|fix|correct|save|log|record|change|set|apply)\b)[^\n.!?;]{0,64}\b(?:profile|metric|ftp|cp|lthr|max\s*hr|hrmax|resting\s*hr|rpe|weight|threshold|zones?|activity|ride|run|swim|workout|calendar|schedule|plan)\b/i,
  /\bnothing\s+(?:else\s+)?for\s+you\s+to\s+do\b/i,
  /\bno\s+(?:further\s+)?action\s+(?:is\s+)?(?:needed|required)\s+(?:from|on)\s+your\s+(?:side|end|part)\b/i,
];

const ZH_UNILATERAL_PROMISE_PATTERNS = [
  new RegExp(
    `(?:我来|我会|我(?:现在|这)就|这就|马上|立刻)(?:${ZH_BENEFICIARY_FRAGMENT})?(?:把|将)(?:(?!${ZH_ACTIVE_GAP_NEGATION})[^\\n。！？!?.；;，,]){0,36}(?:更正|更新|修改|保存|记录|调整|写入|改(?:成|为|掉|好|正|难|轻)|设(?:成|为|置))`,
    'u',
  ),
  new RegExp(
    `(?:我来|我会|我(?:现在|这)就|这就|马上|立刻)(?:${ZH_BENEFICIARY_FRAGMENT})?(?:现在|立刻|马上|直接|先)?(?:更正|更新|修改|保存|记录|调整|写入|改(?:成|为|掉|好|正|难|轻)|设(?:成|为|置))(?:(?!${ZH_ACTIVE_GAP_NEGATION})[^\\n。！？!?.；;，,]){0,24}(?:RPE|骑行|跑步|游泳|训练|活动|档案|资料|最大心率|静息心率|心率|FTP|CP|LTHR|阈值|体重|指标|区间|课表|日历|计划)`,
    'iu',
  ),
  /(?:你这边|您这边|你那边|您那边)(?:不用|不需要|无需)(?:管了|做任何操作|操心|处理|操作|再管)/u,
];

const EN_NEGATION_OR_CONDITIONAL_BEFORE_ACTIVE_CLAIM_PATTERN =
  /\b(?:nothing|none|neither|never|not|no\s+(?:[a-z]+\s+){0,2}(?:changes?|edits?|updates?|adjustments?|modifications?|workouts?|sessions?|plans?|runs?|rides?|activities|entries|data|weight|ftp|drafts?|proposals?)|hasn['’]t|haven['’]t|didn['’]t|wasn['’]t|weren['’]t|won['’]t|has\s+not|have\s+not|did\s+not|was\s+not|were\s+not|will\s+not|if|when|once|before|unless|until|whether|could|would|should|shall|can|might|may)\b/i;

const ZH_CONFIRMATION_BAR_DIRECTIVE_PATTERNS = [
  /(?:下方|下面|底部)[^\n。！？!?.；;]{0,12}(?:确认栏|确认框|确认条|確認欄|確認框|確認條)/u,
  /(?:在|点|点击|去|查看)[^\n。！？!?.；;]{0,12}(?:确认栏|确认框|确认条|確認欄|確認框|確認條)[^\n。！？!?.；;]{0,16}(?:点|点击|确认|应用|套用|生效|確認)/u,
  /(?:点|点击|點|點擊)(?:一下)?[“"「]?确认(?:变更|修改|应用)?[”"」]?(?:后|即可|就会|就能)?(?:生效|应用|套用)/u,
];

const EN_CONFIRMATION_BAR_DIRECTIVE_PATTERNS = [
  /\b(?:confirmation\s+bar|confirm\s+(?:it|changes?|the\s+changes?)\s+(?:in\s+the\s+bar\s+)?below|click\s+["“']?confirm(?:\s+changes)?["”']?\s+(?:in\s+the\s+bar\s+)?below)\b/i,
];

/**
 * Deterministically detect when a text-only assistant step claims that edits
 * were logged/saved/updated/placed on the calendar, promises a unilateral
 * background fix, or directs the athlete to click the confirmation bar even
 * though no staging/mutation tool returned a receipt in this turn.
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

  // Split into sentences first, then evaluate each clause with negation-aware
  // matching. A leading conditional clause may exempt subsequent unilateral
  // promises or confirmation-bar explanations within the same sentence, but a
  // trailing question can never retroactively excuse an earlier assertive claim.
  const sentences = text
    .split(/(?<=[。！？!?.\n；;])/u)
    .map((s) => s.trim())
    .filter(Boolean);

  let sawConfirmationDirective = false;

  for (const sentence of sentences) {
    const clauses = splitIntoClauses(sentence);
    let hasLeadingConditional = false;

    for (const clause of clauses) {
      if (NO_DRAFT_YET_DISCLAIMER_PATTERNS.some((p) => p.test(clause))) {
        continue;
      }

      const clauseIsConditional =
        LEADING_CONDITIONAL_CONFIRMATION_PATTERNS.some((p) => p.test(clause));
      if (clauseIsConditional) {
        hasLeadingConditional = true;
      }
      if (CLAUSE_QUESTION_OR_OFFER_CUE_PATTERNS.some((p) => p.test(clause))) {
        continue;
      }

      if (
        !hasLeadingConditional &&
        (clauseHasUnnegatedClaim(
          clause,
          EN_STAGED_CALENDAR_ACTION_CLAIM_PATTERNS,
          EN_NEGATION_BEFORE_STAGED_CLAIM_PATTERN,
        ) ||
          clauseHasUnnegatedClaim(
            clause,
            ZH_STAGED_CALENDAR_ACTION_CLAIM_PATTERNS,
            ZH_NEGATION_PATTERN,
          ))
      ) {
        return {
          detected: true,
          reason: 'staged_calendar_action_claim',
        };
      }
      if (
        clauseHasUnnegatedClaim(
          clause,
          EN_ACTIVE_MUTATION_COMPLETION_CLAIM_PATTERNS,
          EN_NEGATION_OR_CONDITIONAL_BEFORE_ACTIVE_CLAIM_PATTERN,
        ) ||
        clauseHasUnnegatedClaim(
          clause,
          ZH_ACTIVE_MUTATION_COMPLETION_CLAIM_PATTERNS,
          ZH_NEGATION_PATTERN,
        )
      ) {
        return {
          detected: true,
          reason: 'unbacked_mutation_completion_claim',
        };
      }
      if (
        !hasLeadingConditional &&
        (clauseHasUnnegatedClaim(
          clause,
          EN_UNILATERAL_PROMISE_PATTERNS,
          EN_NEGATION_OR_CONDITIONAL_BEFORE_ACTIVE_CLAIM_PATTERN,
        ) ||
          clauseHasUnnegatedClaim(
            clause,
            ZH_UNILATERAL_PROMISE_PATTERNS,
            ZH_NEGATION_PATTERN,
          ))
      ) {
        return {
          detected: true,
          reason: 'unilateral_background_action_promise',
        };
      }
      if (
        !hasLeadingConditional &&
        (clauseHasUnnegatedClaim(
          clause,
          EN_CONFIRMATION_BAR_DIRECTIVE_PATTERNS,
          EN_NEGATION_BEFORE_CLAIM_PATTERN,
        ) ||
          clauseHasUnnegatedClaim(
            clause,
            ZH_CONFIRMATION_BAR_DIRECTIVE_PATTERNS,
            ZH_NEGATION_PATTERN,
          ))
      ) {
        sawConfirmationDirective = true;
      }
    }
  }

  if (!args.hasPreExistingPendingChanges && sawConfirmationDirective) {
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

const EN_CLAUSE_VERB_CUE_PATTERN =
  /(?:\b(?:was|were|is|are|has|have|had|did|do|does|made|changed|updated|moved|applied|saved|recorded|deleted|removed|cancelled|canceled|postponed|rescheduled|set|modified|touched|remained|stayed|kept|happened|occurred|altered|edited|adjusted|needed|went|got|left|affected)\b|n['’]t\b)/i;

const ZH_COMMITTED_MUTATION_CLAIM_PATTERNS = [
  new RegExp(
    `(?:已(?:经)?(?:(?:为您|为你|帮你|帮您|替你|替您|给你|给您)?(?:执行|更新|修改|调整|更正|记录|保存|添加|删除|推迟|移动|取消|暂停|应用|设(?:成|为|置)|改(?:成|为|难|轻|掉|好|正))|(?:为您|为你|帮你|帮您|替你|替您|给你|给您)?(?:把|将)(?:(?!${ZH_NEGATION_FRAGMENT}).){0,40}(?:更新|修改|调整|更正|记录|保存|添加|删除|推迟|移动|取消|暂停|应用|设(?:成|为|置)|改(?:成|为|难|轻|掉|好|正)))|现已(?:生效|完成))`,
    'u',
  ),
  new RegExp(
    `(?:现在|目前)(?:(?!${ZH_NEGATION_FRAGMENT}).){0,40}(?:更新为|修改为|调整为|更正为|设(?:成|为|置为)|记录为|已生效)`,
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

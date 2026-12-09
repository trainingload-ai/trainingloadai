import { hasCurrentDecisionConfirmation } from './coach-workout-change';

export function hasCalendarConflictApproval(
  prompt: string | undefined,
): boolean {
  const text = prompt?.trim() ?? '';
  const lastClause =
    text
      .split(/[,，;；]|并|且|\band\b/i)
      .at(-1)
      ?.trim() ?? '';
  const affirmative =
    /^(?:我)?(?:仍然|仍要|仍|依然|请|决定)?(?:确认(?:应用|执行)?|同意(?:执行|应用)?|应用)(?:(?:这些|当前|本次|全部|上述|这次|这份)?(?:调整|变更|草稿|方案))?(?:吧|了)?[。！.!]*$/.test(
      lastClause,
    ) ||
    /^(?:I\s+)?(?:still\s+)?(?:confirm|apply|approve)(?:\s+(?:these|the|all|current))?(?:\s+(?:changes|draft|schedule))?(?:\s+now)?[.!]*$/i.test(
      lastClause,
    );
  return (
    hasCurrentDecisionConfirmation(text, text) &&
    affirmative &&
    !/[不没未非别勿]|拒绝|反对|犹豫|避开|取消|排除|考虑|如果|假如|稍后|以后|\b(?:no|not|never|refuse|decline|reject|doubt|avoid|except|cancel|wait|if|unless)\b/i.test(
      text,
    ) &&
    /休息|疾病|生病|受伤|假期|赛事|冲突|\b(?:rest|sick|illness|injur\w*|vacation|race|competition|conflict)\b/i.test(
      text,
    ) &&
    /(?:仍然|仍|依然|接受|了解|知道|已知|即使)|\b(?:accept|understand|aware|despite|still)\b/i.test(
      text,
    ) &&
    /确认|同意(?:执行|应用)|应用(?:变更|调整)|\b(?:confirm|apply|approve)\b/i.test(
      text,
    )
  );
}

/** Confirmation evidence must come from the complete current user turn. */
export function hasCurrentCalendarConfirmation(
  prompt: string | undefined,
  quote: string,
): boolean {
  const text = prompt?.trim() ?? '';
  if (!text || text !== quote.trim()) return false;
  if (
    /(?:先|只)(?:保存|评估)|等我|等待|再(?:确认|应用)|(?:保存|评估)后|\b(?:save|assess|review)\b.*\b(?:first|before)\b/i.test(
      text,
    )
  )
    return false;
  if (hasCalendarConflictApproval(text)) return true;
  const approval =
    /^(?:(?:好的?|可以|行|没问题)[，,\s]*)?(?:(?:我)?(?:确认|同意)(?:应用|执行|提交)?|(?:请)?(?:直接)?(?:应用|执行|提交)|(?:按这个|照这个)(?:方案|安排|计划)?(?:执行)?)(?:一下)?(?:(?:这些|这份|这次|当前|全部|上述|本次|这个|该)?(?:调整|变更|草稿|计划|课表|方案))?(?:吧)?[。.!！]*$/.test(
      text,
    ) ||
    /^(?:好的?|可以|行|没问题|yes|okay|ok|oui|ja|sí|sim|네)[。.!！]*$/i.test(
      text,
    );
  if (approval && hasCurrentDecisionConfirmation(text, quote)) return true;
  if (
    /^(?:please )?(?:confirm|apply|commit|approve)(?:(?: these| the| this| all)? (?:changes|draft|schedule|plan))?(?: now| please)?[.!]*$/i.test(
      text,
    )
  )
    return true;
  // These are explicit requests to apply the existing assessed draft, not date selections.
  return (
    /^(?:(?:你)?(?:能不能|能|能否|可不可以|可以)|请|麻烦)?(?:直接)?(?:帮我|替我|帮忙)(?:确认|应用|提交)(?:(?:一下)?(?:这些|这份|这次|当前|全部|上述)?(?:调整|变更|草稿|计划|课表))?(?:一下)?(?:吗|么|吧)?[?？。.!！]*$/.test(
      text,
    ) ||
    /^(?:你)?不能(?:帮我|替我)(?:确认|应用)(?:吗|么)[?？。.!！]*$/.test(text) ||
    /^(?:can|could|would|will) you(?: please)? (?:confirm|apply|commit)(?:(?: these| the| this)? (?:changes|draft|schedule|plan))?(?: for me)?[?!.]*$/i.test(
      text,
    )
  );
}

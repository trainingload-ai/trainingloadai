import { hasCurrentDecisionConfirmation } from './coach-workout-change';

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

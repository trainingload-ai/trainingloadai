import { safeParseAskUserQuestionData } from '@shared/ai-coach-schema';

export function isPlanClarification(raw: unknown): boolean {
  const metadata = safeParseAskUserQuestionData(raw)?.metadata;
  return (
    metadata?.skill === 'plan-builder' &&
    !metadata.assessmentCaseId &&
    !metadata.assessmentQuestionId
  );
}

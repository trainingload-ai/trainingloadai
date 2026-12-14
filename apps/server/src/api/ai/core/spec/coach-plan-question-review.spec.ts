import { describe, expect, it } from '@jest/globals';
import { isPlanClarification } from '../coach-plan-question-review';

const baseQuestion = {
  id: 'days',
  header: 'Preferred days',
  question: 'Which days would you like to run?',
  options: [
    { value: 'one', label: 'Option one' },
    { value: 'two', label: 'Option two' },
  ],
};

describe('isPlanClarification', () => {
  it('identifies plan-builder clarification questions without assessment case bindings', () => {
    expect(
      isPlanClarification({
        questions: [baseQuestion],
        metadata: { skill: 'plan-builder' },
      }),
    ).toBe(true);
    expect(
      isPlanClarification({
        questions: [baseQuestion],
        metadata: {
          skill: 'plan-builder',
          assessmentCaseId: 'case-1',
          assessmentQuestionId: 'q-1',
        },
      }),
    ).toBe(false);
    expect(
      isPlanClarification({
        questions: [baseQuestion],
        metadata: { skill: 'schedule-management' },
      }),
    ).toBe(false);
  });
});

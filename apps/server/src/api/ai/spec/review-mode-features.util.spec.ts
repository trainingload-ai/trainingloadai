import { describe, expect, it } from '@jest/globals';
import { parseAiReviewModeFeatures } from '../review-mode-features.util';

describe('legacy review preferences', () => {
  it.each([
    [undefined, true],
    ['not-json', true],
    ['1', true],
    ['true', true],
    ['是', true],
    ['0', false],
    ['false', false],
    ['no', false],
    [
      '{"activityReview":true,"dailyReview":true,"weeklyReview":true,"monthlyReview":true,"planReview":false}',
      false,
    ],
    ['{"weeklyReview":true}', true],
  ] as const)('keeps only planReview from %j', (value, planReview) => {
    expect(parseAiReviewModeFeatures(value)).toEqual({
      activityReview: false,
      dailyReview: false,
      weeklyReview: false,
      monthlyReview: false,
      planReview,
    });
  });
});

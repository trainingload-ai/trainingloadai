import {
  COACH_SKILL_LABELS,
  COACH_TOOL_LABELS,
} from '@shared/ai-coach-activity-catalog';
import { getCoachSkills } from '../skill.registry';
import { COACH_TOOL_DEFINITIONS } from '../tool.registry';

describe('Coach public activity catalog', () => {
  it('names every registered skill and tool without executing them', () => {
    const skillLabelKeys = new Set(Object.keys(COACH_SKILL_LABELS));
    for (const skill of getCoachSkills()) {
      expect(skillLabelKeys.has(skill.name)).toBe(true);
    }
    const toolLabelKeys = new Set(Object.keys(COACH_TOOL_LABELS));
    for (const tool of COACH_TOOL_DEFINITIONS) {
      expect(toolLabelKeys.has(tool.name)).toBe(true);
    }
  });
});
import { describe, expect, it } from '@jest/globals';

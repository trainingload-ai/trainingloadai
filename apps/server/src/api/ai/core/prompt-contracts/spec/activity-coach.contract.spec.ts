import { describe, expect, it } from '@jest/globals';
import { SportType } from '@prisma/client';
import { resolveActivityCoachSportContext } from '../../../activity-coach-sport-context';
import {
  ACTIVITY_AI_REVIEW_PROMPT_VERSION,
  ACTIVITY_REVIEW_TASK_INSTRUCTIONS_REVISION,
  buildActivityCoachSystemPrompt,
  buildActivityReviewTaskInstructions,
  compileActivityCoachMessages,
  formatActivityCoachCompiledPromptLog,
  withActivityCoachPromptAddendum,
} from '../activity-coach.contract';

describe('activity-coach prompt contract', () => {
  const sportContext = resolveActivityCoachSportContext({
    sportType: SportType.UNKNOWN,
    sportDefinitionCode: 'STRENGTH_TRAINING',
  });

  it('ends the background task instructions with the output language, after the contract and evidence', () => {
    const instructions = buildActivityReviewTaskInstructions({
      systemContract: 'CONTRACT',
      activityEvidence: '{"activity_name":"Morning run"}',
      lang: 'zh',
    });
    const language = instructions.indexOf(
      'Output language: write the entire markdown',
    );
    expect(language).toBeGreaterThan(
      instructions.indexOf('ACTIVITY_EVIDENCE_END'),
    );
    expect(instructions.indexOf('ACTIVITY_EVIDENCE_BEGIN')).toBeGreaterThan(
      instructions.indexOf('ACTIVITY_REVIEW_CONTRACT_END'),
    );
    expect(instructions).toContain('in Simplified Chinese (locale zh)');
    expect(instructions).toContain('none of them selects the output language');
    expect(
      buildActivityReviewTaskInstructions({
        systemContract: '',
        activityEvidence: '',
        lang: 'en',
      }),
    ).toContain('in English (locale en)');
    // Stored reviews are keyed by the contract version; the wrapper has its own revision in the dedupe key.
    expect(ACTIVITY_AI_REVIEW_PROMPT_VERSION).toBe('activity_ai_review_v11');
    expect(ACTIVITY_REVIEW_TASK_INSTRUCTIONS_REVISION).toBe(2);
  });

  it('keeps the system prompt in English and writes analysis in the requested locale', () => {
    const prompt = buildActivityCoachSystemPrompt({
      sportContext,
      lang: 'ja',
    });

    expect(prompt).toContain(
      `Prompt version: ${ACTIVITY_AI_REVIEW_PROMPT_VERSION}`,
    );
    expect(prompt).toContain(
      'Write athlete-facing prose in locale: ja (Japanese)',
    );
    expect(prompt).toContain('Trainingload.ai AI Coach');
    expect(prompt).toContain('dedicated personal endurance coach');
    expect(prompt).toContain('speaking directly to them');
    expect(prompt).toContain('Never refer to yourself');
    expect(prompt).toContain('# Role');
    expect(prompt).toContain('# Coach voice');
    expect(prompt).toContain('Output Markdown only');
    expect(prompt).toContain('Do not use emoji');
    expect(prompt).toContain('Open with one concise coaching verdict');
    expect(prompt).toContain('Use pace.average_formatted verbatim');
    expect(prompt).toContain('# Time grounding');
    expect(prompt).toContain(
      'historical_load is a snapshot ending on temporal_context.historical_load_as_of',
    );
    expect(prompt).toContain(
      'When recency=historical, do not prescribe calendar-relative actions',
    );
    expect(prompt).toContain('STRENGTH_TRAINING');
    expect(prompt).toContain(
      'Do not output pace, distance, elevation, cadence',
    );
    expect(prompt).not.toContain('你是用户的私人运动教练');
    expect(prompt).not.toContain('请用中文撰写解读正文');
  });

  it('resolves traditional Chinese instead of collapsing every non-English locale to zh', () => {
    const prompt = buildActivityCoachSystemPrompt({
      sportContext,
      lang: 'zh-Hant-TW',
    });

    expect(prompt).toContain(
      'Write athlete-facing prose in locale: zh-hant (Traditional Chinese)',
    );
    expect(prompt).not.toContain('locale: zh (Simplified Chinese)');
  });

  it('compiles system plus user JSON and formats the constructed prompt for logs', () => {
    const messages = compileActivityCoachMessages({
      sportContext,
      unifiedInputJson: '{"sportType":"UNKNOWN"}',
      lang: 'de',
    });

    expect(messages[0]?.role).toBe('system');
    expect(messages[1]?.role).toBe('user');
    expect(messages[1]?.content).toBe('{"sportType":"UNKNOWN"}');

    const log = formatActivityCoachCompiledPromptLog({
      locale: 'de',
      activityId: 12,
      userId: 'user-1',
      messages,
    });
    expect(log).toContain('单次活动 AI 教练解读');
    expect(log).toContain('locale=de');
    expect(log).toContain('activityId=12');
    expect(log).toContain(String(messages[0]?.content));
  });

  it('appends extra instructions after the core prompt without rewriting it', () => {
    const core = buildActivityCoachSystemPrompt({
      sportContext,
      lang: 'en',
    });
    const combined = withActivityCoachPromptAddendum(
      core,
      '# Public tool addendum\nJSON only.',
    );
    expect(combined.startsWith(core)).toBe(true);
    expect(combined.slice(core.length)).toBe(
      '\n\n# Public tool addendum\nJSON only.',
    );
  });

  it('omits # Role and # Coach voice when includeRoleAndVoice is false to avoid double stacking in background coach tasks', () => {
    const backgroundContract = buildActivityCoachSystemPrompt({
      sportContext,
      lang: 'zh',
      includeRoleAndVoice: false,
    });
    expect(backgroundContract).not.toContain('# Role');
    expect(backgroundContract).not.toContain('# Coach voice');
    expect(backgroundContract).toContain('# Output language');
    expect(backgroundContract).toContain('# Sport rules');
    expect(backgroundContract).toContain('# Writing rules');

    const messages = compileActivityCoachMessages({
      sportContext,
      unifiedInputJson: '{"sportType":"RUN"}',
      lang: 'zh',
      includeRoleAndVoice: false,
    });
    expect(messages[0]?.content).not.toContain('# Role');
    expect(messages[0]?.content).not.toContain('# Coach voice');
  });
});

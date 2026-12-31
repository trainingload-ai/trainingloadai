import { describe, expect, it } from '@jest/globals';
import { coachReplyLanguageInstruction } from '@shared/coach-reply-language';
import { buildCoachSystemPrompt } from '../coach.prompt';

describe('coach reply language contract (I-27A)', () => {
  it('never forces English in interactive conversation ui_fallback mode', () => {
    const lines = coachReplyLanguageInstruction('en', {
      mode: 'conversation',
      source: 'ui_fallback',
    });
    const text = lines.join('\n');
    expect(text).not.toContain(
      'The required athlete-facing language for this turn is English',
    );
    expect(text).toContain("athlete's latest message language");
    expect(text).toContain('fall back to English only when');
    expect(text).toContain('ask_user_question');
    expect(text).toContain('memory.propose_update.summary');
    expect(text).toContain('athlete.md');
  });

  it('keeps strict locale requirement for background/server-owned tasks', () => {
    const lines = coachReplyLanguageInstruction('en', { mode: 'strict' });
    expect(lines.join('\n')).toContain(
      'The required athlete-facing language for this turn is English.',
    );

    const serverPrompt = buildCoachSystemPrompt('en', null, null, {
      serverOwnedTask: true,
    });
    expect(serverPrompt).toContain(
      'The required athlete-facing language for this turn is English.',
    );
    expect(serverPrompt).toContain('Resolved locale: "en"');
  });

  it('uses conversation-first language guidance in interactive buildCoachSystemPrompt', () => {
    const fallbackPrompt = buildCoachSystemPrompt('en', null, null, {
      replyLanguageSource: 'ui_fallback',
    });
    expect(fallbackPrompt).not.toContain(
      'The required athlete-facing language for this turn is English.',
    );
    expect(fallbackPrompt).toContain('UI fallback locale: "en"');

    const detectedPrompt = buildCoachSystemPrompt('it', null, null, {
      replyLanguageSource: 'detected_prompt',
    });
    expect(detectedPrompt).toContain('Reply in Italian (italiano)');
    expect(detectedPrompt).toContain('Turn locale: "it" (detected_prompt)');
  });
});

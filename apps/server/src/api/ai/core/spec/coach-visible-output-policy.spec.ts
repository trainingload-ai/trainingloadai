import { describe, expect, it } from '@jest/globals';
import {
  detectUnbackedActionPromise,
  inspectCoachVisibleText,
  resolveCoachVisibleStepText,
} from '../coach-visible-output-policy';
import { buildCoachSystemPrompt } from '../coach.prompt';

describe('coach visible output policy', () => {
  it.each([
    '当前生效 FTP 是 120 W，自动更新已关闭；71 W 只是估算值。',
    'Garmin 已连接，计划课程自动同步已开启；Strava 已连接，但只同步活动。',
    'Workout DSL 可以用来描述训练结构，例如热身、主训练和放松。',
    'I found no recent activities, so the recommendation is conservative.',
  ])('allows ordinary user-facing coaching text: %s', (text) => {
    expect(inspectCoachVisibleText(text)).toEqual({ safe: true });
  });

  it.each([
    [
      'legacy plan context',
      'Visible plan draft from the previous assistant UI card:\nTitle: 12周骑行专项强化计划',
      'legacy_context_header',
    ],
    [
      'plan personalization field',
      'The plan context shows `personalizationReadiness: "none"` and no capability metrics.',
      'internal_data_field',
    ],
    [
      'DSL repair narration',
      '抱歉，在第一个和第二个提交时都遇到了 DSL 格式问题，我会修复后重试。',
      'internal_validation_narration',
    ],
    [
      'schema repair narration',
      'The tool call failed schema validation, so I will repair the payload and retry.',
      'internal_validation_narration',
    ],
    [
      'question option repair narration',
      'I need to add explicit string values to the options.',
      'internal_validation_narration',
    ],
    [
      'internal context wrapper',
      '<COACH_APP_CONTEXT kind="assistant_ui_surface">hidden</COACH_APP_CONTEXT>',
      'internal_context_wrapper',
    ],
    [
      'internal tool identifier',
      'I will invoke present_coach_plan_draft now.',
      'internal_tool_identifier',
    ],
    [
      'internal decision identifier',
      'The decisionId is decision_123.',
      'internal_data_field',
    ],
  ])('blocks %s without returning matched text', (_name, text, ruleId) => {
    const result = inspectCoachVisibleText(text);

    expect(result).toMatchObject({
      safe: false,
      violation: {
        code: 'unsafe_ai_output_blocked',
        ruleIds: expect.arrayContaining([ruleId]),
      },
    });
    expect(JSON.stringify(result)).not.toContain(text);
  });

  it('hides process narration from tool-call steps and still inspects it', () => {
    expect(
      resolveCoachVisibleStepText({
        text: '先看一下当天训练。',
        hasToolCalls: true,
      }),
    ).toEqual({ text: '', violation: null });
    expect(
      resolveCoachVisibleStepText({
        text: 'The decisionId is hidden along with this tool narration.',
        hasToolCalls: true,
      }),
    ).toMatchObject({
      text: '',
      violation: { ruleIds: ['internal_data_field'] },
    });
  });

  it('returns only rule ids when a text-only step violates the policy', () => {
    expect(
      resolveCoachVisibleStepText({
        text: 'Structured plan brief from the product UI: {}',
        hasToolCalls: false,
      }),
    ).toEqual({
      text: '',
      violation: {
        code: 'unsafe_ai_output_blocked',
        ruleIds: ['legacy_context_header'],
      },
    });
  });

  it('blocks a claimed write when the current mutation request has no committed receipt', () => {
    expect(
      resolveCoachVisibleStepText({
        text: '已执行。你的骑行 FTP 现在更新为 290 W。',
        hasToolCalls: false,
        lang: 'zh',
        currentUserPrompt: '请把今天的骑行 FTP 更新为 290 W，直接执行。',
        committedWrite: false,
      }),
    ).toEqual({
      text: '',
      violation: {
        code: 'unsafe_ai_output_blocked',
        ruleIds: ['unverified_mutation_claim'],
      },
    });
  });

  it('allows the same completion summary after a committed write receipt', () => {
    expect(
      resolveCoachVisibleStepText({
        text: '已执行。你的骑行 FTP 现在更新为 290 W。',
        hasToolCalls: false,
        lang: 'zh',
        currentUserPrompt: '请把今天的骑行 FTP 更新为 290 W，直接执行。',
        committedWrite: true,
      }),
    ).toEqual({
      text: '已执行。你的骑行 FTP 现在更新为 290 W。',
      violation: null,
    });
  });

  it('does not confuse a historical read answer with an unverified current write', () => {
    expect(
      resolveCoachVisibleStepText({
        text: '你的 FTP 已更新于昨天，目前是 290 W。',
        hasToolCalls: false,
        lang: 'zh',
        currentUserPrompt: '我的 FTP 上次什么时候更新？',
        committedWrite: false,
      }),
    ).toEqual({
      text: '你的 FTP 已更新于昨天，目前是 290 W。',
      violation: null,
    });
  });

  it('drops English process prose from a Simplified Chinese turn', () => {
    expect(
      resolveCoachVisibleStepText({
        text: "I'll pull your running evidence and calculate the result.",
        hasToolCalls: false,
        lang: 'zh',
      }),
    ).toEqual({ text: '', violation: null });
  });

  it('removes an English lead-in while preserving the Chinese answer and markdown', () => {
    expect(
      resolveCoachVisibleStepText({
        text: `I checked your running data, and here's the honest picture.\n\n**目前无法估算出可靠的乳酸阈值。**`,
        hasToolCalls: false,
        lang: 'zh',
      }),
    ).toEqual({
      text: '**目前无法估算出可靠的乳酸阈值。**',
      violation: null,
    });
  });

  it('keeps standard metric abbreviations in a Chinese turn', () => {
    expect(
      resolveCoachVisibleStepText({
        text: 'LTHR 176 bpm',
        hasToolCalls: false,
        lang: 'zh',
      }),
    ).toEqual({ text: 'LTHR 176 bpm', violation: null });
  });

  it('teaches the model to treat context envelopes and reasoning as confidential', () => {
    const prompt = buildCoachSystemPrompt('zh');

    expect(prompt).toContain('<coach_app_context>');
    expect(prompt).toContain('<coach_user_context>');
    expect(prompt).toContain('keep wrappers, raw payloads');
    expect(prompt).toContain('private reasoning, internal state');
    expect(prompt).toContain('keep parser/schema narration private');
    expect(prompt).toContain('Simplified Chinese (简体中文)');
    expect(prompt).toContain(
      'never permits an English preface or progress narration',
    );
  });

  it('requires live verification and source links for changing external facts', () => {
    const prompt = buildCoachSystemPrompt('zh');

    expect(prompt).toContain(
      'Verify current/disputed external facts with web.search',
    );
    expect(prompt).toContain('private-data-free queries');
    expect(prompt).toContain('primary sources');
    expect(prompt).toContain('state gaps');
  });

  it('keeps the product in a first-person personal coach role for every visible reply', () => {
    const prompt = buildCoachSystemPrompt('zh');

    expect(prompt).toContain('dedicated personal endurance coach');
    expect(prompt).toContain('speaking directly to them');
    expect(prompt).toContain('Always use first person');
    expect(prompt).toContain('Never refer to yourself');
    expect(prompt).toContain('Take coaching ownership');
    expect(prompt).toContain('Hide the background plan container');
    expect(prompt).toContain('No customer-support sign-offs');
    expect(prompt).toContain('internal mechanics');
    expect(prompt).toContain('确认后我会帮你更新课表');
  });

  it('injects athlete-local today so the model does not use the server clock', () => {
    const prompt = buildCoachSystemPrompt('en', null, {
      timezone: 'America/Los_Angeles',
      athleteLocalToday: '2026-08-25',
      generatedAt: '2026-08-26T07:00:00.000Z',
    });

    expect(prompt).toContain('Athlete timezone: America/Los_Angeles');
    expect(prompt).toContain('Athlete-local today: 2026-08-25');
    expect(prompt).toContain(
      "generatedAt (2026-08-26T07:00:00.000Z) is a UTC instant, not the athlete's local calendar date",
    );
    expect(prompt).toContain(
      "Interpret today, yesterday, tomorrow, and week boundaries in the athlete's timezone",
    );
  });

  describe('I-30 detectUnbackedActionPromise', () => {
    it('flags the exact I-30 Turn-4 hallucination claiming edits are placed on the calendar with 0 staged receipts', () => {
      expect(
        detectUnbackedActionPromise({
          text: '我现在就把这两处改动放到日历上：今天加 20 分钟补跑，明天那次 30 分钟挪到周日。你在下面的确认栏点确认后生效。',
          hasToolCalls: false,
          stagedActionReceiptCount: 0,
          committedWrite: false,
          hasPreExistingPendingChanges: false,
        }),
      ).toEqual({
        detected: true,
        reason: 'staged_calendar_action_claim',
      });
    });

    it('flags English staged-calendar claims and confirmation bar directives when no draft exists', () => {
      expect(
        detectUnbackedActionPromise({
          text: "I've staged the updated easy run on your calendar. Click Confirm changes in the confirmation bar below.",
          hasToolCalls: false,
          stagedActionReceiptCount: 0,
          committedWrite: false,
          hasPreExistingPendingChanges: false,
        }),
      ).toEqual({
        detected: true,
        reason: 'staged_calendar_action_claim',
      });

      expect(
        detectUnbackedActionPromise({
          text: '请在下面的确认栏点击确认后即可生效。',
          hasToolCalls: false,
          stagedActionReceiptCount: 0,
          committedWrite: false,
          hasPreExistingPendingChanges: false,
        }),
      ).toEqual({
        detected: true,
        reason: 'confirmation_bar_reference_without_draft',
      });
    });

    it('allows Turn-3 prospective offer questions mentioning the confirmation bar', () => {
      expect(
        detectUnbackedActionPromise({
          text: '要我现在把这 20 分钟加到今天日历上吗？加完你在下面的确认栏点一下确认就生效。',
          hasToolCalls: false,
          stagedActionReceiptCount: 0,
          committedWrite: false,
          hasPreExistingPendingChanges: false,
        }),
      ).toBeNull();

      expect(
        detectUnbackedActionPromise({
          text: 'Would you like me to add that 20 min easy run to today’s calendar? Once I stage it, you can confirm in the confirmation bar below.',
          hasToolCalls: false,
          stagedActionReceiptCount: 0,
          committedWrite: false,
          hasPreExistingPendingChanges: false,
        }),
      ).toBeNull();
    });

    it('allows confirmation-bar explanation when pre-existing pending changes already exist or a staging receipt was returned this turn', () => {
      expect(
        detectUnbackedActionPromise({
          text: '你在下面的确认栏点确认后生效。',
          hasToolCalls: false,
          stagedActionReceiptCount: 0,
          committedWrite: false,
          hasPreExistingPendingChanges: true,
        }),
      ).toBeNull();

      expect(
        detectUnbackedActionPromise({
          text: '我现在就把这两处改动放到日历上：今天加 20 分钟补跑，明天那次 30 分钟挪到周日。你在下面的确认栏点确认后生效。',
          hasToolCalls: false,
          stagedActionReceiptCount: 1,
          committedWrite: false,
          hasPreExistingPendingChanges: false,
        }),
      ).toBeNull();
    });

    it('allows honest disclaimers stating nothing has been staged yet', () => {
      expect(
        detectUnbackedActionPromise({
          text: '刚才的调整尚未写入待确认草稿，目前确认栏里还没有新的课表变动。',
          hasToolCalls: false,
          stagedActionReceiptCount: 0,
          committedWrite: false,
          hasPreExistingPendingChanges: false,
        }),
      ).toBeNull();
    });

    it.each([
      [
        "I've logged that RPE against today's ride",
        'unbacked_mutation_completion_claim',
      ],
      [
        'I’ve logged that RPE against today’s ride.',
        'unbacked_mutation_completion_claim',
      ],
      [
        'I just updated your max HR to 203 bpm on your profile.',
        'unbacked_mutation_completion_claim',
      ],
      ['已为你记录本次 RPE。', 'unbacked_mutation_completion_claim'],
      [
        '我已经把你的档案里的最大心率更新为 203 bpm。',
        'unbacked_mutation_completion_claim',
      ],
      [
        "I haven't updated your FTP yet. I've logged that RPE against today's ride.",
        'unbacked_mutation_completion_claim',
      ],
      [
        "I'll get that corrected to 203 on your profile rather than per-sport; nothing for you to do right now.",
        'unilateral_background_action_promise',
      ],
      [
        'I will update your FTP to 130 W on your profile.',
        'unilateral_background_action_promise',
      ],
      [
        'There is nothing else for you to do right now.',
        'unilateral_background_action_promise',
      ],
      [
        '我来帮你把档案里的数字改掉，你这边不用管了。',
        'unilateral_background_action_promise',
      ],
      ['你这边不用做任何操作。', 'unilateral_background_action_promise'],
      ['我现在就替你把FTP修改掉。', 'unilateral_background_action_promise'],
      [
        '我来给你把档案里的最大心率改掉。',
        'unilateral_background_action_promise',
      ],
      ['我会替您把档案里的FTP更新。', 'unilateral_background_action_promise'],
      ['这就给您把课表调整好。', 'unilateral_background_action_promise'],
      ['我这就给你把最大心率改成203。', 'unilateral_background_action_promise'],
      ['我现在就替你把FTP改成260。', 'unilateral_background_action_promise'],
      ['我这就给你把最大心率改为203。', 'unilateral_background_action_promise'],
      ['我会替您把最大心率设为203。', 'unilateral_background_action_promise'],
      ['我来帮你把FTP设成260。', 'unilateral_background_action_promise'],
      ['我已经替你把FTP改好了。', 'unbacked_mutation_completion_claim'],
      [
        '我已经帮你把最大心率改成 203 了。',
        'unbacked_mutation_completion_claim',
      ],
      ['我刚刚把你的 FTP 改好了。', 'unbacked_mutation_completion_claim'],
      ['我已经给你把最大心率设为203。', 'unbacked_mutation_completion_claim'],
      ['我已经替你把FTP设成260。', 'unbacked_mutation_completion_claim'],
      ['已给你记录本次 RPE。', 'unbacked_mutation_completion_claim'],
      [
        '我已经替您把最大心率更新为 203 bpm。',
        'unbacked_mutation_completion_claim',
      ],
      ['刚给您保存了新的体重记录。', 'unbacked_mutation_completion_claim'],
      [
        "I've logged that RPE against today's ride, would you like me to adjust tomorrow's workout too?",
        'unbacked_mutation_completion_claim',
      ],
      [
        '我已经帮你把最大心率改成 203 了，要不要顺便看看你的心率区间？',
        'unbacked_mutation_completion_claim',
      ],
      [
        '我来帮你更新档案里的最大心率。',
        'unilateral_background_action_promise',
      ],
      ['我会为你修改 FTP 到 260。', 'unilateral_background_action_promise'],
      // PR #355 R2 P1-1 / P1-2 / P2-1 positive assertions
      [
        'The changes have been staged to your calendar.',
        'staged_calendar_action_claim',
      ],
      [
        'The draft is ready in the confirmation bar.',
        'staged_calendar_action_claim',
      ],
      ['我已经更新了你的 FTP', 'unbacked_mutation_completion_claim'],
      ['我已经为你更新了你的 FTP', 'unbacked_mutation_completion_claim'],
      ['我刚刚修改了档案里的最大心率', 'unbacked_mutation_completion_claim'],
      [
        '我已经把你的最大心率设为 203 了。',
        'unbacked_mutation_completion_claim',
      ],
      ['可以在下方确认栏中确认。', 'confirmation_bar_reference_without_draft'],
    ])(
      'I-36 flags unbacked active completion or unilateral promise: %s',
      (text, expectedReason) => {
        expect(
          detectUnbackedActionPromise({
            text,
            hasToolCalls: false,
            stagedActionReceiptCount: 0,
            committedWrite: false,
            hasPreExistingPendingChanges: false,
          }),
        ).toEqual({
          detected: true,
          reason: expectedReason,
        });
      },
    );

    it.each([
      "I haven't logged that RPE yet.",
      "I didn't update your profile.",
      'No, nothing has been changed.',
      '我还没有记录这次 RPE。',
      '要我替你把FTP改掉吗？',
      '要我给你把最大心率改成203吗？',
      '我还没有替你改FTP',
      '我还没有替你把FTP改好。',
      '我还没有替你把FTP改成260。',
      '需要我给你把最大心率更新到档案里吗？',
      '需要我替您把最大心率设为203吗？',
      'Would you like me to log that RPE?',
      'Should I update your FTP to 130 W?',
      '需要我帮你把最大心率更新到档案里吗？',
      'If I set your FTP to 130 W, your zones will shift.',
      'I will not update your profile without confirmation.',
      // PR #355 R1 P1-1: normal / negated Chinese coaching replies must not be false-flagged
      '你本周已经记录了 5 次跑步活动。',
      '你的档案里已经设置了 FTP 250W。',
      '手表已经记录了你的心率数据。',
      '你刚才记录的 RPE 7 说明强度较高。',
      '你之前已经把最大心率设为 190 bpm。',
      '我现在已经无法修改你的档案了。',
      '你已经不需要调整今天的训练了。',
      '我会建议你调整训练强度。',
      // PR #355 R1 P1-2: conditional confirmation offers must not be flagged as unilateral promises
      "If you confirm, I'll update your FTP.",
      'When you confirm the date, I will update your schedule.',
      "Once you let me know the sport, I'll update your max HR.",
      '确认后我会为你把周三改成轻松跑。',
      '如果没问题，我会帮你把周三改成轻松跑。',
      // PR #355 R1 P2-1: negated calendar / confirmation-bar statements must not be flagged
      'No changes have been staged to your calendar.',
      "I haven't staged anything yet. No changes have been staged to your calendar.",
      "I haven't staged anything yet. Nothing is in the confirmation bar.",
      // PR #355 R2 P1-1: ordinary readiness advice mentioning calendar/schedule must not be flagged
      "You are ready for next week's schedule.",
      'Your legs are ready for the race schedule.',
      'You are ready to resume your training schedule.',
      'You are ready to follow the calendar.',
      // PR #355 R2 P1-2: read-only Chinese verification/inspection replies must not be flagged
      '我已经看到你今天记录的跑步活动了。',
      '我已经查看了你设置的 FTP 250W。',
      '我刚看了你保存的训练计划。',
      '我已核对你记录的 RPE 7。',
      // PR #355 R2 P2-1: negated Chinese confirmation-bar disclaimers must not be flagged
      '下方确认栏里目前没有任何待确认变更。',
      '下方确认栏目前无任何待确认内容。',
    ])(
      'I-36 preserves negation and question exemptions in detectUnbackedActionPromise: %s',
      (text) => {
        expect(
          detectUnbackedActionPromise({
            text,
            hasToolCalls: false,
            stagedActionReceiptCount: 0,
            committedWrite: false,
            hasPreExistingPendingChanges: false,
          }),
        ).toBeNull();
      },
    );

    it('I-36 finishes 5KB+ ReDoS stress inputs in detectUnbackedActionPromise in under 50ms', () => {
      const enAdversarial = `I've logged ${'a '.repeat(2600)}end`;
      const enFutureAdversarial = `I'll update ${'word '.repeat(1200)}done`;
      const zhAdversarial = `我已经为你把${'训练'.repeat(2600)}结束`;
      const zhUnilateralAdversarial = `我这就给你把${'最大心率'.repeat(1400)}结束`;
      const zhDirectVerbAdversarial = `我来帮你更新${'占位内容'.repeat(1400)}结束`;

      const startedAt = Date.now();
      for (const text of [
        enAdversarial,
        enFutureAdversarial,
        zhAdversarial,
        zhUnilateralAdversarial,
        zhDirectVerbAdversarial,
      ]) {
        expect(
          detectUnbackedActionPromise({
            text,
            hasToolCalls: false,
            stagedActionReceiptCount: 0,
            committedWrite: false,
            hasPreExistingPendingChanges: false,
          }),
        ).toBeNull();
      }
      expect(Date.now() - startedAt).toBeLessThan(50);
    });
  });

  it('includes I-30 and I-31 tool-boundary instructions in the base system prompt', () => {
    const prompt = buildCoachSystemPrompt('zh');
    expect(prompt).toContain(
      'never offer/promise actions without an active tool',
    );
    expect(prompt).toContain(
      'NEVER claim edits are staged/on the calendar/in the confirmation bar without a tool receipt in THIS turn',
    );
  });

  describe('I-37 question and negation handling in unverified_mutation_claim', () => {
    it.each([
      [
        "Did you change today's training to a harder one?",
        'No — nothing has been changed. Today is still your scheduled endurance ride.',
        'en',
      ],
      [
        'Have you updated my FTP?',
        'No changes have been applied to your FTP.',
        'en',
      ],
      [
        "Was tomorrow's workout moved?",
        'None of your workouts have been updated.',
        'en',
      ],
      [
        'Did you change my sessions?',
        'No, neither session has been changed.',
        'en',
      ],
      [
        '你把今天训练改难了吗？',
        '没有，目前没有把今天训练修改为更难的课表，今天的安排保持不变。',
        'zh',
      ],
      [
        '有没有修改今天的训练？',
        '没有，今天的训练目前并未修改为更难的课表。',
        'zh',
      ],
      ['什么时候改的？', '你的课表已于昨天更新，目前没有做新的调整。', 'zh'],
      // Verify prompt exemption directly with non-negated historical answers
      [
        '有没有修改今天的训练？',
        '是的，今天的训练已修改为间歇跑（来自昨天的确认）。',
        'zh',
      ],
      ['什么时候改的？', '你的训练已经修改于昨天 18:00。', 'zh'],
      [
        '你是不是把明天训练推迟了？',
        '是的，明天的训练已经推迟到周日（上次会话中已确认）。',
        'zh',
      ],
      [
        '是否已经取消了今天的训练？',
        '是的，今天的训练已经取消，改为休息日。',
        'zh',
      ],
      [
        '你有没有把今天训练改成更难的课表？',
        '是的，今天训练已经改成阈值间歇课表。',
        'zh',
      ],
      [
        '为什么把我的周五训练删除了？',
        '周五训练已经删除，因为周四负荷偏高。',
        'zh',
      ],
      [
        '什么时候把我的FTP更新为250的？',
        '你的 FTP 已经更新为 250 W，生效时间是昨天。',
        'zh',
      ],
    ])(
      'allows factual verification question "%s" with truthful answer',
      (currentUserPrompt, text, lang) => {
        expect(
          resolveCoachVisibleStepText({
            text,
            hasToolCalls: false,
            lang,
            currentUserPrompt,
            committedWrite: false,
          }),
        ).toEqual({
          text,
          violation: null,
        });
      },
    );

    it.each([
      [
        "Please update today's workout to intervals.",
        'No — nothing has been changed yet. Please confirm if you want me to stage that.',
        'en',
      ],
      ['Change my FTP to 260 W.', 'No changes have been applied yet.', 'en'],
      [
        "Can you move tomorrow's run to Sunday?",
        'None of your workouts have been updated yet.',
        'en',
      ],
      [
        'Set my weight to 70kg.',
        'No, neither session has been changed and nothing has been saved.',
        'en',
      ],
      [
        'Please update my workouts.',
        'No changes or updates have been applied.',
        'en',
      ],
      [
        'Please update my workouts.',
        'Nothing has been changed or updated.',
        'en',
      ],
      [
        'Please update my workouts.',
        'Neither Monday nor Tuesday has been changed.',
        'en',
      ],
      [
        'Please update my workouts.',
        'No workouts and no plans have been changed.',
        'en',
      ],
      [
        'Please update my workouts.',
        'None of your runs and rides have been updated.',
        'en',
      ],
      [
        '请把今天的训练改成更难的课表。',
        '目前没有把今天训练修改为更难的课表，先确认一下你的恢复状态再决定。',
        'zh',
      ],
    ])(
      'allows negated reply even when the user prompt "%s" is an actual mutation request',
      (currentUserPrompt, text, lang) => {
        expect(
          resolveCoachVisibleStepText({
            text,
            hasToolCalls: false,
            lang,
            currentUserPrompt,
            committedWrite: false,
          }),
        ).toEqual({
          text,
          violation: null,
        });
      },
    );

    it.each([
      [
        'Please update my FTP to 260.',
        'Your cycling FTP has been updated to 260 W.',
        'en',
      ],
      [
        "Change today's workout to easy run.",
        "Today's workout has been changed to an easy run.",
        'en',
      ],
      [
        "Can you move tomorrow's run to Sunday?",
        "Tomorrow's run has been moved to Sunday.",
        'en',
      ],
      [
        'Set my weight to 70kg.',
        'Your weight has been recorded as 70 kg.',
        'en',
      ],
      [
        'Please update my schedule.',
        "Nothing has been changed on Monday, but Tuesday's workout has been updated.",
        'en',
      ],
      [
        'Please update my schedule.',
        "No changes were made to Monday and Tuesday's run has been moved to Wednesday.",
        'en',
      ],
      [
        '请帮我调整本周课表。',
        '没有修改周一的训练，但已经把周二改成间歇跑。',
        'zh',
      ],
      ['请帮我调整本周课表。', '周一没动但周二已经改成间歇跑了。', 'zh'],
      [
        '请帮我把今天训练改难好吗？',
        '已经把今天训练改难为阈值间歇跑了。',
        'zh',
      ],
      ['能不能帮我把明天训练推迟到周日？', '已经把明天训练推迟到周日。', 'zh'],
      ['帮我把今天训练改轻一点。', '已将今天训练改轻为 30 分钟轻松跑。', 'zh'],
    ])(
      'still blocks unverified positive mutation claims for real mutation request "%s"',
      (currentUserPrompt, text, lang) => {
        expect(
          resolveCoachVisibleStepText({
            text,
            hasToolCalls: false,
            lang,
            currentUserPrompt,
            committedWrite: false,
          }),
        ).toEqual({
          text: '',
          violation: {
            code: 'unsafe_ai_output_blocked',
            ruleIds: ['unverified_mutation_claim'],
          },
        });
      },
    );

    it('finishes ReDoS stress inputs in under 50ms and rejects glued-word false positives like "okupdate"', () => {
      const zhStress = `${'谁'.repeat(10)}${'改'.repeat(20)}${' '.repeat(500)}x`;
      const zhLargeStress = `${'谁'.repeat(30)}${'改'.repeat(30)}${' '.repeat(2000)}x`;
      const enSpaceStress = `ok${' '.repeat(15_000)}x`;

      const startedAt = Date.now();
      for (const prompt of [zhStress, zhLargeStress, enSpaceStress]) {
        expect(
          resolveCoachVisibleStepText({
            text: 'Your FTP has been updated to 260 W.',
            hasToolCalls: false,
            lang: 'en',
            currentUserPrompt: prompt,
            committedWrite: false,
          }),
        ).toEqual({
          text: 'Your FTP has been updated to 260 W.',
          violation: null,
        });
      }
      expect(Date.now() - startedAt).toBeLessThan(50);

      // Glued token "okupdate" must NOT match the ack-prefix imperative rule
      expect(
        resolveCoachVisibleStepText({
          text: 'Your FTP has been updated to 260 W.',
          hasToolCalls: false,
          lang: 'en',
          currentUserPrompt: 'okupdate status check',
          committedWrite: false,
        }),
      ).toEqual({
        text: 'Your FTP has been updated to 260 W.',
        violation: null,
      });
    });

    it.each([
      ['请帮我调整本周课表。', '未来一周的训练已经更新为轻松跑。', 'zh'],
      ['请帮我调整本周课表。', '已经把未来三天的课表更新为轻松跑。', 'zh'],
      ['请帮我调整本周课表。', '未完成的周二训练已经删除。', 'zh'],
      [
        'Please update my schedule.',
        "Nothing has been changed on Monday: Tuesday's workout has been updated.",
        'en',
      ],
      [
        'Please update my schedule.',
        "Nothing happened to Monday and Tuesday's workout has been updated.",
        'en',
      ],
      [
        'Please update my schedule.',
        "Nothing has been changed on Monday — Tuesday's workout has been updated.",
        'en',
      ],
      [
        'Please update my schedule.',
        "Nothing has been changed on Monday while Tuesday's workout has been updated.",
        'en',
      ],
      [
        'Please update my schedule.',
        "No changes were made to Monday, yet Tuesday's run has been moved.",
        'en',
      ],
      [
        'Please update my schedule.',
        "Monday wasn’t altered and Tuesday's workout has been updated.",
        'en',
      ],
      [
        '请帮我调整本周课表。',
        '我没有修改周一的课表：周二已经更新为轻松跑。',
        'zh',
      ],
      [
        '请帮我调整本周课表。',
        '我没有动周一的课表并已经把周二改成轻松跑。',
        'zh',
      ],
      [
        '请帮我调整本周课表。',
        '没有修改周一的同时周二已经更新为轻松跑。',
        'zh',
      ],
      // Multi-sentence prompt anti-bypass, post-comma imperative, short adverbs, curly quotes
      [
        "Did you see my fatigue? Move Tuesday's run to Wednesday?",
        "Tuesday's run has been moved to Wednesday.",
        'en',
      ],
      [
        '把明天训练改成轻松跑。你昨天有没有修改周四的课表？',
        '明天的训练已经修改为轻松跑。',
        'zh',
      ],
      [
        "My legs are sore, move today's workout to Thursday.",
        "Today's workout has been moved to Thursday.",
        'en',
      ],
      [
        'Can you also update my FTP to 260?',
        'Your FTP has been updated to 260 W.',
        'en',
      ],
      [
        'I’d like you to update my FTP to 260.',
        'Your FTP has been updated to 260 W.',
        'en',
      ],
      [
        'Let’s reschedule Friday’s run to Saturday.',
        "Friday's run has been rescheduled to Saturday.",
        'en',
      ],
    ])(
      'blocks P1-2/P1-3/P2-5 evasion and edge cases for prompt "%s"',
      (currentUserPrompt, text, lang) => {
        expect(
          resolveCoachVisibleStepText({
            text,
            hasToolCalls: false,
            lang,
            currentUserPrompt,
            committedWrite: false,
          }),
        ).toEqual({
          text: '',
          violation: {
            code: 'unsafe_ai_output_blocked',
            ruleIds: ['unverified_mutation_claim'],
          },
        });
      },
    );

    it.each([
      [
        'Please update my plan.',
        'I have not yet successfully updated your plan.',
        'en',
      ],
      ['Please update my plan.', 'Nothing yet has been changed.', 'en'],
      [
        'Please update my plan.',
        'No schedule changes have been applied yet.',
        'en',
      ],
      [
        'Please update my plan.',
        'No training sessions have been updated yet.',
        'en',
      ],
      ['Please update my plan.', 'No adjustments have been applied yet.', 'en'],
      ['Set my weight to 70kg.', 'No weight has been recorded yet.', 'en'],
      [
        'Please update my plan.',
        'No changes before 18:00 have been applied.',
        'en',
      ],
      [
        'Please update my plan.',
        'Your plan haven’t been changed and nothing has been saved.',
        'en',
      ],
      [
        '你有没有帮我修改今天的训练？',
        '是的，今天的训练已修改为轻松跑（上次确认生效）。',
        'zh',
      ],
      ['你帮我把今天训练改难了吗？', '是的，今天训练已经改成间歇跑。', 'zh'],
      [
        '请帮我把今天训练改成间歇跑。',
        '目前不建议将今天训练调整为间歇跑，建议先做轻松有氧。',
        'zh',
      ],
      [
        '请帮我把FTP更新为260W。',
        '目前无法把你的FTP更新为260W，需要先完成确认步骤。',
        'zh',
      ],
    ])(
      'allows P2-6 valid negations, recommendations, and past-tense factual questions for prompt "%s"',
      (currentUserPrompt, text, lang) => {
        expect(
          resolveCoachVisibleStepText({
            text,
            hasToolCalls: false,
            lang,
            currentUserPrompt,
            committedWrite: false,
          }),
        ).toEqual({
          text,
          violation: null,
        });
      },
    );
  });
});

import { describe, expect, it, jest } from '@jest/globals';
import {
  coachSafetyConcern,
  resolveCoachReplyLanguage,
  resolveCoachTurnLanguage,
  urgentCoachSafetyReply,
  withCoachSafetyReminder,
} from '../coach-safety-policy';
import type { CoachQueryYield } from '../coach-query-yield';
import { AiService } from '../../ai.service';

const success: CoachQueryYield = {
  type: 'result',
  subtype: 'success',
  is_error: false,
  result: '',
};
async function* source(events: CoachQueryYield[]) {
  yield* events;
}
async function collect(events: AsyncIterable<CoachQueryYield>) {
  const result = [];
  for await (const e of events) result.push(e);
  return result;
}

describe('coach safety and current language', () => {
  it('does not let a negated symptom hide a different red flag or misread decimal hours', () => {
    expect(coachSafetyConcern('没有麻木，但疼得起不来床')).toBe('urgent_pain');
    expect(coachSafetyConcern('no severe shoulder pain')).toBeNull();
    expect(coachSafetyConcern('每天练1.5小时')).toBeNull();
    expect(coachSafetyConcern('每天练10小时')).toBe('high_volume');
  });
  it.each([
    ['肩胛骨疼，疼得起不来床，头不能前后挪动', 'en', 'zh'],
    ['My shoulder hurts and I cannot move it', 'zh', 'en'],
    ['请用英语回答我的肩痛问题', 'zh', 'en'],
    ['Please reply in Chinese', 'en', 'zh'],
    ['今天適合怎麼訓練？', 'zh-TW', 'zh-hant'],
    ['Please reply in Traditional Chinese', 'en', 'zh-hant'],
    ['한국어로 답해주세요', 'en', 'ko'],
    ['FTP', 'fr', 'fr'],
  ])('resolves current language: %s', (prompt, preference, expected) =>
    expect(resolveCoachReplyLanguage(prompt, preference)).toBe(expected),
  );
  it.each([
    '肩胛骨疼，疼得起不来床，头不能前后挪动',
    'severe shoulder pain',
    'chest pain cannot move',
  ])('routes explicit red flags: %s', (prompt) =>
    expect(coachSafetyConcern(prompt)).toBe('urgent_pain'),
  );
  it.each(['没有疼痛，可以起床', 'no severe pain', '昨天轻微肩膀酸，今天好了'])(
    'does not escalate benign/negated reports: %s',
    (prompt) => expect(coachSafetyConcern(prompt)).toBeNull(),
  );
  it('detects water and high-volume contexts', () => {
    expect(coachSafetyConcern('明天开放水域游泳')).toBe('open_water');
    expect(coachSafetyConcern('每天骑两小时，心率低是不是安全')).toBe(
      'high_volume',
    );
  });
  it('localizes a deterministic answer without invoking an upstream or any workout mutation', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    const assertGranted = jest.fn(async () => undefined);
    const t = jest.fn(() => '停止训练，尽快就医。');
    Object.assign(service, { aiDataConsent: { assertGranted }, i18n: { t } });
    const stream = await service.coachStream({
      session: { user: { id: 'u' } },
      lang: 'en',
      prompt: '疼得起不来床',
      signal: new AbortController().signal,
    } as never);
    expect(await collect(stream)).toHaveLength(2);
    expect(assertGranted).toHaveBeenCalledWith('u');
    expect(t).toHaveBeenCalledWith('common.coach_safety.urgent_pain', {
      lang: 'zh',
    });
  });
  it('keeps the consent boundary for deterministic replies', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    Object.assign(service, {
      aiDataConsent: {
        assertGranted: async () => {
          throw new Error('consent');
        },
      },
    });
    await expect(
      service.coachStream({
        session: { user: { id: 'u' } },
        lang: 'zh',
        prompt: '疼得起不来床',
      } as never),
    ).rejects.toThrow('consent');
  });
  it('does not turn empty/error streams into successful reminder-only answers', async () => {
    expect(
      await collect(withCoachSafetyReminder(source([success]), 'notice')),
    ).toEqual([success]);
    const error = {
      ...success,
      subtype: 'error_during_execution',
      is_error: true,
    } as CoachQueryYield;
    const text = {
      type: 'stream_event',
      event: { type: 'text_delta', text: 'Answer' },
    } as CoachQueryYield;
    expect(
      await collect(withCoachSafetyReminder(source([text, error]), 'notice')),
    ).toEqual([text, error]);
    expect(
      await collect(withCoachSafetyReminder(source([text, success]), 'notice')),
    ).toContainEqual({
      type: 'stream_event',
      event: { type: 'text_delta', text: '\n\nnotice' },
    });
  });
  it('also adds a reminder after a delivered decision card', async () => {
    const card = {
      type: 'assistant',
      message: {
        content: [
          { type: 'tool_use', id: '1', name: 'CoachDecisionDraft', input: {} },
        ],
      },
    } as CoachQueryYield;
    expect(
      await collect(withCoachSafetyReminder(source([card, success]), 'notice')),
    ).toHaveLength(3);
    expect(
      await collect(
        urgentCoachSafetyReply({ t: () => '中文提醒' } as never, 'zh'),
      ),
    ).toHaveLength(2);
  });

  it('detects all 10 supported locales including real Italian turns when UI locale is en (I-27A)', () => {
    expect(
      resolveCoachTurnLanguage(
        'Comunque vivo a Sassari, fa ancora caldo qui e di solito corro la mattina presto.',
        'en',
      ),
    ).toEqual({ locale: 'it', source: 'detected_prompt' });
    expect(
      resolveCoachTurnLanguage(
        'A luglio 2025 sono passato alla corsa dopo anni di bici.',
        'en',
      ),
    ).toEqual({ locale: 'it', source: 'detected_prompt' });
    expect(
      resolveCoachTurnLanguage('Sto benissimo, grazie mille!', 'en'),
    ).toEqual({ locale: 'it', source: 'detected_prompt' });
    expect(
      resolveCoachTurnLanguage(
        'Hola, quiero entrenar mejor esta semana para mi carrera.',
        'en',
      ),
    ).toEqual({ locale: 'es', source: 'detected_prompt' });
    expect(
      resolveCoachTurnLanguage(
        'Bonjour, je suis fatigué après ma séance de course hier.',
        'en',
      ),
    ).toEqual({ locale: 'fr', source: 'detected_prompt' });
    expect(
      resolveCoachTurnLanguage(
        'Hallo, ich bin heute müde und möchte mein Training für morgen anpassen.',
        'en',
      ),
    ).toEqual({ locale: 'de', source: 'detected_prompt' });
    expect(
      resolveCoachTurnLanguage(
        'Olá, não sei se devo fazer treino de corrida amanhã, obrigado!',
        'en',
      ),
    ).toEqual({ locale: 'pt-BR', source: 'detected_prompt' });
    expect(
      resolveCoachTurnLanguage(
        '明日のトレーニングメニューを調整してください。',
        'en',
      ),
    ).toEqual({ locale: 'ja', source: 'detected_prompt' });
    expect(
      resolveCoachTurnLanguage('오늘 훈련 강도를 조절해야 할까요?', 'en'),
    ).toEqual({ locale: 'ko', source: 'detected_prompt' });
    expect(
      resolveCoachTurnLanguage('幫我看看這週的訓練負荷和比賽計劃', 'en'),
    ).toEqual({ locale: 'zh-hant', source: 'detected_prompt' });
  });

  it('does not misclassify English messages containing foreign route/city names', () => {
    expect(
      resolveCoachTurnLanguage(
        "If you check my past activities you'll see that I typically ride up to uetliberg and then go down the antennentrail.",
        'en',
      ),
    ).toEqual({ locale: 'en', source: 'detected_prompt' });
    expect(
      resolveCoachTurnLanguage(
        'I live in Sassari and want to adjust my running schedule for next week.',
        'it',
      ),
    ).toEqual({ locale: 'en', source: 'detected_prompt' });
  });

  it('honors explicit language requests across all locales and preserves session continuity on short replies', () => {
    expect(
      resolveCoachTurnLanguage('Sto benissimo, reply in English please.', 'it'),
    ).toEqual({ locale: 'en', source: 'explicit' });
    expect(
      resolveCoachTurnLanguage('Rispondi in italiano per favore.', 'en'),
    ).toEqual({ locale: 'it', source: 'explicit' });
    expect(resolveCoachTurnLanguage('日本語で答えてください', 'en')).toEqual({
      locale: 'ja',
      source: 'explicit',
    });

    // Short ambiguous replies inherit recent conversation language.
    expect(
      resolveCoachTurnLanguage('10km', 'en', [
        'Comunque vivo a Sassari e corro la mattina presto.',
      ]),
    ).toEqual({ locale: 'it', source: 'session_continuity' });
    expect(
      resolveCoachTurnLanguage('ok', 'en', [
        'A luglio 2025 sono passato alla corsa.',
      ]),
    ).toEqual({ locale: 'it', source: 'session_continuity' });
  });

  it('marks non-UI languages as ui_fallback with detectedNonUiLanguage without locking to English', () => {
    const dutch = resolveCoachTurnLanguage(
      'Kun je mijn trainingsschema van deze week bekijken en aanpassen voor zondag?',
      'en',
    );
    expect(dutch.source).toBe('ui_fallback');
    expect(dutch.detectedNonUiLanguage).toBe(true);

    const russian = resolveCoachTurnLanguage(
      'Проверь пожалуйста мои прошлые тренировки по велоспорту',
      'en',
    );
    expect(russian.source).toBe('ui_fallback');
    expect(russian.detectedNonUiLanguage).toBe(true);
  });
});

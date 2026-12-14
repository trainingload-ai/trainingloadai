import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  COACH_DSML_LEAK_FALLBACK_I18N_KEY,
  containsCoachDsmlLeak,
  createCoachDsmlLeakStreamGuard,
  findCoachDsmlLeak,
  resolveCoachDsmlLeakFallbackCopy,
  sanitizeCoachDsmlLeakForDisplay,
  sanitizeDsmlSampleForLog,
  stripCoachDsmlLeak,
} from '../coach-dsml-leak-guard';

describe('coach-dsml-leak-guard', () => {
  const spacedScreenshotLeak =
    '< | DSML | | calls>< | DSML | | invoke name="plan_calendar_edit">< | DSML | | parameter name="edits">[{"action":"MOVE"}]</ | DSML | | parameter></ | DSML | | invoke></ | DSML | | calls>';
  const fullWidthLeak =
    '<｜DSML｜function_calls><｜DSML｜invoke name="plan_calendar_edit"><｜DSML｜parameter name="planId">p1</｜DSML｜parameter></｜DSML｜invoke></｜DSML｜function_calls>';
  const asciiLeak =
    '<|DSML|function_calls><|DSML|invoke name="plan_calendar_edit"></|DSML|invoke></|DSML|function_calls>';
  const deepSeekNativeTokenLeak =
    '<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>function<｜tool▁sep｜>plan_calendar_edit\n```json\n{}\n```<｜tool▁call▁end｜><｜tool▁calls▁end｜>';

  it.each([
    ['spaced screenshot DSML variant', spacedScreenshotLeak, 'dsml_tag'],
    ['standard full-width DSML variant', fullWidthLeak, 'dsml_tag'],
    ['ASCII half-width DSML variant', asciiLeak, 'dsml_tag'],
    ['multiline DSML tag', '<\n |\n DSML \n| invoke name="x">', 'dsml_tag'],
    ['closing DSML tag', '</｜DSML｜function_calls>', 'dsml_tag'],
    [
      'DeepSeek native tool calls begin token',
      deepSeekNativeTokenLeak,
      'deepseek_tool_token',
    ],
    [
      'ASCII DeepSeek tool call begin token',
      '<|tool_call_begin|>plan_calendar_edit<|tool_call_end|>',
      'deepseek_tool_token',
    ],
  ])('detects %s accurately', (_name, sample, expectedKind) => {
    const match = findCoachDsmlLeak(sample);
    expect(match).not.toBeNull();
    expect(match?.index).toBe(0);
    expect(match?.kind).toBe(expectedKind);
    expect(containsCoachDsmlLeak(sample)).toBe(true);
  });

  it.each([
    '普通中文和 English 混排训练建议，今天安排 45 分钟轻松跑。',
    '配速参考：Z2 | 5:30/km，心率区间 < 148 bpm，恢复期建议 1 < 2 天。',
    '| 日期 | 课次 | 目标配速 |\n| --- | --- | --- |\n| 周一 | Z2 有氧跑 | 5:30/km |\n| 周三 | 阈值间歇 | 4:25/km |',
    '数学不等式：当 1 < 2 且 x < |y| 时，a < b | c > d 均成立。',
    '```ts\nif (hr < 150 && pace > 300) {\n  return zone | flag;\n}\n```',
    '| DSML | 说明 |\n| --- | --- |\n| 示例 | 普通 Markdown 表格不应误伤 |',
    'HTML 示例：<div>hello</div> 与 <br> 标签。',
  ])('causes zero false positives on legitimate text: %s', (text) => {
    expect(findCoachDsmlLeak(text)).toBeNull();
    expect(containsCoachDsmlLeak(text)).toBe(false);
    expect(stripCoachDsmlLeak(text)).toBe(text);

    // Streaming through 1-char chunks and full chunk must preserve exact text.
    const guard = createCoachDsmlLeakStreamGuard();
    let streamed = '';
    for (const ch of text) {
      const res = guard.push(ch);
      expect(res.leaked).toBe(false);
      streamed += res.safeText;
    }
    streamed += guard.flush();
    expect(streamed).toBe(text);
  });

  it('buffers only tiny ambiguous prefixes across chunk boundaries and emits normal text immediately', () => {
    const guard = createCoachDsmlLeakStreamGuard();

    // Normal text with no `<` emits immediately with zero buffering.
    const r1 = guard.push('本周已经安排好周二轻松跑，配速 Z2 | 5:30/km。');
    expect(r1.safeText).toBe('本周已经安排好周二轻松跑，配速 Z2 | 5:30/km。');
    expect(guard.hasPending).toBe(false);

    // Chunk ending with `<` holds only `<`.
    const r2 = guard.push('心率保持在 <');
    expect(r2.safeText).toBe('心率保持在 ');
    expect(guard.hasPending).toBe(true);

    // Next chunk disambiguates as ` 148 bpm`, immediately releasing `< 148 bpm`.
    const r3 = guard.push(' 148 bpm 即可。');
    expect(r3.safeText).toBe('< 148 bpm 即可。');
    expect(r3.leaked).toBe(false);
    expect(guard.hasPending).toBe(false);
    expect(guard.flush()).toBe('');
  });

  it('intercepts cross-chunk spaced DSML leak without flashing a single leaked character', () => {
    const guard = createCoachDsmlLeakStreamGuard();
    const chunks = [
      '好的，我来帮你调整周三训练。',
      '< | DS',
      'ML | | calls>< | DSML | | invoke name="plan_calendar_edit">',
      '< | DSML | | parameter name="edits">secret</ | DSML | | parameter>',
    ];

    const emitted: string[] = [];
    const newlyDetectedFlags: boolean[] = [];
    for (const chunk of chunks) {
      const res = guard.push(chunk);
      if (res.safeText) emitted.push(res.safeText);
      newlyDetectedFlags.push(res.newlyDetected);
    }
    const tail = guard.flush();
    if (tail) emitted.push(tail);

    expect(emitted.join('')).toBe('好的，我来帮你调整周三训练。');
    expect(guard.leaked).toBe(true);
    expect(newlyDetectedFlags).toEqual([false, false, true, false]);
    expect(emitted.join('')).not.toContain('DSML');
    expect(emitted.join('')).not.toContain('< |');
  });

  it('intercepts full-width DSML and DeepSeek tool tokens split character-by-character', () => {
    for (const payload of [
      `安全前缀\n${fullWidthLeak}`,
      `安全前缀\n${deepSeekNativeTokenLeak}`,
    ]) {
      const guard = createCoachDsmlLeakStreamGuard();
      let out = '';
      for (const ch of payload) {
        out += guard.push(ch).safeText;
      }
      out += guard.flush();
      expect(guard.leaked).toBe(true);
      expect(out).toBe('安全前缀\n');
    }
  });

  it('preserves a literal trailing `<` on flush when no leak occurred', () => {
    const guard = createCoachDsmlLeakStreamGuard();
    expect(guard.push('目标心率 <').safeText).toBe('目标心率 ');
    expect(guard.leaked).toBe(false);
    expect(guard.flush()).toBe('<');
  });

  it('sanitizes historical DSML leaks for display with a gentle fallback notice', () => {
    const notice =
      '刚才生成回复时模型格式出现异常，已自动拦截。请再试一次或点击重新生成。';
    expect(sanitizeCoachDsmlLeakForDisplay(spacedScreenshotLeak, notice)).toBe(
      notice,
    );
    expect(
      sanitizeCoachDsmlLeakForDisplay(
        `我已查看本周课表。\n${fullWidthLeak}`,
        notice,
      ),
    ).toBe(`我已查看本周课表。\n\n${notice}`);
    expect(
      sanitizeCoachDsmlLeakForDisplay('正常内容，含 Z2 | 5:30/km 与 1 < 2', notice),
    ).toBe('正常内容，含 Z2 | 5:30/km 与 1 < 2');
  });

  it('redacts parameter values in structured DSML log samples', () => {
    const sample = sanitizeDsmlSampleForLog(
      '<｜DSML｜invoke name="plan_calendar_edit"><｜DSML｜parameter name="notes">private injury detail</｜DSML｜parameter>',
    );
    expect(sample).toContain('plan_calendar_edit');
    expect(sample).not.toContain('private injury detail');
  });

  it('provides non-empty dsmlLeakFallback copy across all 10 server locales', () => {
    const locales = [
      'de',
      'en',
      'es',
      'fr',
      'it',
      'ja',
      'ko',
      'pt-BR',
      'zh',
      'zh-hant',
    ];
    for (const locale of locales) {
      const filePath = resolve(
        __dirname,
        `../../../../../../../packages/messages/server/${locale}/common.json`,
      );
      const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as {
        coachRuntime?: { dsmlLeakFallback?: string };
      };
      expect(typeof parsed.coachRuntime?.dsmlLeakFallback).toBe('string');
      expect(parsed.coachRuntime?.dsmlLeakFallback?.trim().length).toBeGreaterThan(
        10,
      );
    }

    expect(
      resolveCoachDsmlLeakFallbackCopy({
        i18n: {
          t: ((key: string) =>
            key === COACH_DSML_LEAK_FALLBACK_I18N_KEY
              ? '刚才生成回复时模型格式出现异常，已自动拦截。请再试一次或点击重新生成。'
              : key) as never,
        },
        lang: 'zh',
      }),
    ).toBe(
      '刚才生成回复时模型格式出现异常，已自动拦截。请再试一次或点击重新生成。',
    );
  });
});

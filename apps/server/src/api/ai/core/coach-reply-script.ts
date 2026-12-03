import { resolveSupportedLocale } from '@/utils/locale.util';

export function coachReplyHasExpectedScript(
  text: string,
  language: string,
  minimumMismatchLength?: number,
) {
  const latin = (text.match(/\p{Script=Latin}/gu) ?? []).length;
  const han = (text.match(/\p{Script=Han}/gu) ?? []).length;
  const kana = (text.match(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu) ?? [])
    .length;
  const hangul = (text.match(/\p{Script=Hangul}/gu) ?? []).length;
  const locale = resolveSupportedLocale(language);
  // Reject only clear script mismatches; proper names and short labels may differ.
  switch (locale) {
    case 'zh':
    case 'zh-hant':
      return (
        Math.max(latin, kana, hangul) <
        Math.max(minimumMismatchLength ?? 15, han * 2)
      );
    case 'ja':
      return (
        (han + kana < 15 || kana > 0) &&
        Math.max(latin, hangul) <
          Math.max(minimumMismatchLength ?? 15, (han + kana) * 2)
      );
    case 'ko':
      return (
        Math.max(latin, han + kana) <
        Math.max(minimumMismatchLength ?? 15, hangul * 2)
      );
    default:
      return (
        han + kana + hangul < Math.max(minimumMismatchLength ?? 12, latin * 2)
      );
  }
}

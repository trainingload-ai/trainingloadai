/**
 * Pure detector, sanitizer, and zero-latency streaming buffer for leaked
 * DeepSeek DSML / native raw tool-call markup (for example
 * `<｜DSML｜function_calls>`, `<|DSML|invoke ...>`,
 * `< | DSML | | calls>< | DSML | | invoke name="plan_calendar_edit">`,
 * and `<｜tool▁calls▁begin｜>`).
 */

export type CoachDsmlLeakKind = "dsml_tag" | "deepseek_tool_token";

export type CoachDsmlLeakMatch = {
  index: number;
  length: number;
  kind: CoachDsmlLeakKind;
  samplePrefix: string;
};

export type CoachDsmlStreamPushResult = {
  safeText: string;
  leaked: boolean;
  newlyDetected: boolean;
  kind?: CoachDsmlLeakKind;
  samplePrefix?: string;
};

const MAX_PREFIX_HOLD_CHARS = 48;
const MAX_SAMPLE_PREFIX_CHARS = 96;

// Matches `<｜DSML｜`, `<|DSML|`, `</｜DSML｜`, and spaced variants such as
// `< | DSML | | calls>` or multiline `< \n | \n DSML \n |`.
const DSML_TAG_RE = /<\s*\/?\s*[｜|]\s*DSML\s*[｜|]/i;

// Matches headless full-width or tight ASCII DSML tool tags if `<` was lost.
const DSML_HEADLESS_TAG_RE =
  /(?:｜\s*DSML\s*｜|\|DSML\|)\s*(?:[｜|]\s*)?(?:function_calls|calls|invoke|parameter)\b/i;

// Matches DeepSeek native special tool-call tokens such as
// `<｜tool▁calls▁begin｜>`, `<｜tool▁call▁begin｜>`, `<｜tool▁sep｜>`,
// `<|tool_calls_begin|>`, and spaced/underscored variants.
const DEEPSEEK_TOOL_TOKEN_RE =
  /<\s*\/?\s*[｜|]\s*tool(?:[\s_\u2581]+(?:calls?|outputs?|section|arguments?|sep|begin|end)){1,4}\s*[｜|]\s*>/i;

const TOOL_TOKEN_KEYWORDS = [
  "call",
  "calls",
  "output",
  "outputs",
  "section",
  "argument",
  "arguments",
  "sep",
  "begin",
  "end",
] as const;

const DSML_HEADLESS_KEYWORDS = [
  "function_calls",
  "calls",
  "invoke",
  "parameter",
] as const;

function formatSamplePrefix(text: string, index: number): string {
  return text
    .slice(index, index + MAX_SAMPLE_PREFIX_CHARS)
    .replace(/\s+/g, " ")
    .trim();
}

export function findCoachDsmlLeak(text: string): CoachDsmlLeakMatch | null {
  if (!text) return null;
  let best: { index: number; length: number; kind: CoachDsmlLeakKind } | null =
    null;

  const candidates: Array<{ re: RegExp; kind: CoachDsmlLeakKind }> = [
    { re: DSML_TAG_RE, kind: "dsml_tag" },
    { re: DSML_HEADLESS_TAG_RE, kind: "dsml_tag" },
    { re: DEEPSEEK_TOOL_TOKEN_RE, kind: "deepseek_tool_token" },
  ];

  for (const candidate of candidates) {
    const match = candidate.re.exec(text);
    if (!match || match.index === undefined) continue;
    if (!best || match.index < best.index) {
      best = {
        index: match.index,
        length: match[0].length,
        kind: candidate.kind,
      };
    }
  }

  if (!best) return null;
  return {
    ...best,
    samplePrefix: formatSamplePrefix(text, best.index),
  };
}

export function containsCoachDsmlLeak(text: string): boolean {
  return findCoachDsmlLeak(text) !== null;
}

function isKeywordPrefix(
  token: string,
  keywords: readonly string[],
): boolean {
  if (!token) return true;
  return keywords.some((kw) => kw.startsWith(token));
}

function isCompleteKeyword(
  token: string,
  keywords: readonly string[],
): boolean {
  return keywords.includes(token);
}

function isPotentialAngleTagPrefix(tail: string): boolean {
  if (!tail.startsWith("<") || tail.length > MAX_PREFIX_HOLD_CHARS) {
    return false;
  }
  // Consume `<`, optional whitespace, optional `/`, optional whitespace.
  const openMatch = /^<\s*(?:\/\s*)?/.exec(tail);
  if (!openMatch) return false;
  const afterOpen = tail.slice(openMatch[0].length);
  if (!afterOpen) return true;

  // Must start with full-width or ASCII pipe.
  if (afterOpen[0] !== "|" && afterOpen[0] !== "｜") return false;
  const afterPipe = afterOpen.slice(1).replace(/^\s+/, "");
  if (!afterPipe) return true;

  const lower = afterPipe.toLowerCase();

  // Check `< | DSML ...` prefix.
  if ("dsml".startsWith(lower)) return true;
  if (/^dsml\s*$/i.test(afterPipe)) return true;

  // Check `< | tool...` prefix.
  if ("tool".startsWith(lower)) return true;
  if (!/^tool[\s_\u2581]/i.test(afterPipe)) return false;

  const afterTool = afterPipe.slice(4);
  const closingPipeMatch = /([｜|]\s*)$/.exec(afterTool);
  const body = closingPipeMatch
    ? afterTool.slice(0, closingPipeMatch.index)
    : afterTool;
  const trailingSep = /[\s_\u2581]$/.test(body);
  const tokens = body
    .toLowerCase()
    .split(/[\s_\u2581]+/)
    .filter(Boolean);

  if (tokens.length > 4) return false;
  if (closingPipeMatch) {
    return (
      tokens.length >= 1 &&
      tokens.every((token) => isCompleteKeyword(token, TOOL_TOKEN_KEYWORDS))
    );
  }
  if (tokens.length === 0) return true;

  const lastIndex = tokens.length - 1;
  for (let i = 0; i < lastIndex; i += 1) {
    if (!isCompleteKeyword(tokens[i], TOOL_TOKEN_KEYWORDS)) return false;
  }
  return trailingSep
    ? isCompleteKeyword(tokens[lastIndex], TOOL_TOKEN_KEYWORDS)
    : isKeywordPrefix(tokens[lastIndex], TOOL_TOKEN_KEYWORDS);
}

function isPotentialFullWidthHeadlessPrefix(tail: string): boolean {
  if (!tail.startsWith("｜") || tail.length > MAX_PREFIX_HOLD_CHARS) {
    return false;
  }
  const afterPipe = tail.slice(1).replace(/^\s+/, "");
  if (!afterPipe) return true;
  const lower = afterPipe.toLowerCase();
  if ("dsml".startsWith(lower)) return true;
  const dsmlMatch = /^dsml\s*(?:｜\s*(?:[｜|]\s*)?)?/i.exec(afterPipe);
  if (!dsmlMatch) return false;
  const rest = afterPipe.slice(dsmlMatch[0].length).toLowerCase();
  if (!rest) return true;
  return isKeywordPrefix(rest, DSML_HEADLESS_KEYWORDS);
}

export function findPotentialCoachDsmlPrefixStart(text: string): number {
  if (!text) return -1;
  const searchStart = Math.max(0, text.length - MAX_PREFIX_HOLD_CHARS);
  for (let i = searchStart; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "<") {
      if (isPotentialAngleTagPrefix(text.slice(i))) return i;
    } else if (ch === "｜") {
      if (isPotentialFullWidthHeadlessPrefix(text.slice(i))) return i;
    }
  }
  return -1;
}

/**
 * Strips any DSML / raw tool-call leak starting from the first leak marker.
 * Clean prose without a leak is returned unchanged.
 */
export function stripCoachDsmlLeak(text: string): string {
  const value = String(text ?? "");
  const match = findCoachDsmlLeak(value);
  if (!match) return value;
  return value.slice(0, match.index).trimEnd();
}

/**
 * Removes an incomplete trailing DSML prefix (for example `< | DS`) when
 * rendering live streaming text as a final client-side safeguard.
 */
export function stripTrailingCoachDsmlPrefix(text: string): string {
  const value = String(text ?? "");
  const prefixIndex = findPotentialCoachDsmlPrefixStart(value);
  if (prefixIndex < 0) return value;
  return value.slice(0, prefixIndex);
}

/**
 * Pure display-layer sanitizer for historical or rendered assistant text.
 * Preserves any clean prefix before a leaked DSML block and replaces/appends
 * a gentle localized notice instead of exposing raw tool markup.
 */
export function sanitizeCoachDsmlLeakForDisplay(
  text: string,
  fallbackNotice?: string,
  options?: { stripTrailingIncompletePrefix?: boolean },
): string {
  const value = String(text ?? "");
  const match = findCoachDsmlLeak(value);
  if (!match) {
    return options?.stripTrailingIncompletePrefix
      ? stripTrailingCoachDsmlPrefix(value)
      : value;
  }
  const cleanPrefix = value.slice(0, match.index).trimEnd();
  const notice = String(fallbackNotice ?? "").trim();
  if (!notice) return cleanPrefix;
  if (!cleanPrefix) return notice;
  return `${cleanPrefix}\n\n${notice}`;
}

/**
 * Stateful streaming guard that passes safe text chunks immediately with near-zero
 * latency, buffering only tiny ambiguous tail prefixes such as `<`, `< |`, or
 * `<｜DS` across chunk boundaries, and cutting off immediately once a leak is confirmed.
 */
export class CoachDsmlLeakStreamGuard {
  private pending = "";
  private _leaked = false;
  private _leakMatch: CoachDsmlLeakMatch | null = null;
  private _droppedChars = 0;

  get leaked(): boolean {
    return this._leaked;
  }

  get hasPending(): boolean {
    return this.pending.length > 0;
  }

  get leakMatch(): CoachDsmlLeakMatch | null {
    return this._leakMatch;
  }

  get droppedChars(): number {
    return this._droppedChars;
  }

  push(chunk: string): CoachDsmlStreamPushResult {
    if (!chunk) {
      return { safeText: "", leaked: this._leaked, newlyDetected: false };
    }
    if (this._leaked) {
      this._droppedChars += chunk.length;
      if (
        this._leakMatch &&
        this._leakMatch.samplePrefix.length < MAX_SAMPLE_PREFIX_CHARS
      ) {
        const merged = `${this._leakMatch.samplePrefix}${chunk}`
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, MAX_SAMPLE_PREFIX_CHARS);
        this._leakMatch = {
          ...this._leakMatch,
          samplePrefix: merged,
        };
      }
      return {
        safeText: "",
        leaked: true,
        newlyDetected: false,
        kind: this._leakMatch?.kind,
        samplePrefix: this._leakMatch?.samplePrefix,
      };
    }

    const combined = this.pending + chunk;
    this.pending = "";

    const match = findCoachDsmlLeak(combined);
    if (match) {
      const safeText = combined.slice(0, match.index);
      this._leaked = true;
      this._leakMatch = match;
      this._droppedChars += combined.length - match.index;
      return {
        safeText,
        leaked: true,
        newlyDetected: true,
        kind: match.kind,
        samplePrefix: match.samplePrefix,
      };
    }

    const prefixStart = findPotentialCoachDsmlPrefixStart(combined);
    if (prefixStart >= 0) {
      this.pending = combined.slice(prefixStart);
      return {
        safeText: combined.slice(0, prefixStart),
        leaked: false,
        newlyDetected: false,
      };
    }

    return {
      safeText: combined,
      leaked: false,
      newlyDetected: false,
    };
  }

  flush(): string {
    if (this._leaked) {
      this.pending = "";
      return "";
    }
    const remaining = this.pending;
    this.pending = "";
    return remaining;
  }
}

export function createCoachDsmlLeakStreamGuard(): CoachDsmlLeakStreamGuard {
  return new CoachDsmlLeakStreamGuard();
}

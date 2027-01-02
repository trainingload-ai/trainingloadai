export type EpistemicTier =
  | 'FACT_DB'
  | 'DERIVED_FROM_ANCHOR'
  | 'MODEL_ESTIMATE'
  | 'UNVERIFIED_MISSING';

export type EpistemicConfidence = 'HIGH' | 'MEDIUM' | 'LOW';

export type EpistemicUnitSystem = 'METRIC' | 'IMPERIAL';

export type CompactTruncationMeta = {
  total: number;
  returned: number;
  truncated: true;
};

/**
 * Compact top-level epistemic envelope attached once per model tool summary.
 * Designed to stay strictly within <= 65 tokens (<= 260 JSON chars) by
 * omitting empty/default fields and avoiding per-row repetition.
 */
export type CompactEpistemicHeader = {
  tier: EpistemicTier;
  source?: string;
  basis?: string;
  confidence?: EpistemicConfidence;
  anchor?: string;
  anchorDriftedTo?: string;
  unitSystem?: EpistemicUnitSystem;
  notLabComparable?: true;
  truncation?: CompactTruncationMeta;
};

export type CompactEpistemicHeaderInput = {
  tier: EpistemicTier;
  source?: string | null;
  basis?: string | null;
  confidence?: EpistemicConfidence | null;
  anchor?: string | null;
  anchorDriftedTo?: string | null;
  unitSystem?: string | null;
  notLabComparable?: boolean;
  truncation?: {
    total: number;
    returned: number;
    truncated?: boolean;
  } | null;
};

export const COMPACT_EPISTEMIC_MAX_TOKENS = 65;
export const COMPACT_EPISTEMIC_MAX_CHARS = COMPACT_EPISTEMIC_MAX_TOKENS * 4;

const FORBIDDEN_VDOT_PATTERN = /\bvdot\b/gi;

/**
 * Ensure athlete/model-visible epistemic strings never leak internal "VDOT"
 * branding; normalize any occurrence to "VO2max".
 */
export function sanitizeEpistemicText(
  value: string | null | undefined,
): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const sanitized = trimmed.replace(FORBIDDEN_VDOT_PATTERN, 'VO2max');
  return sanitized.length > 80 ? sanitized.slice(0, 80) : sanitized;
}

export function normalizeEpistemicUnitSystem(
  value: string | null | undefined,
): EpistemicUnitSystem | undefined {
  const upper = String(value ?? '')
    .trim()
    .toUpperCase();
  if (upper === 'IMPERIAL') return 'IMPERIAL';
  if (upper === 'METRIC') return 'METRIC';
  return undefined;
}

export function deriveEpistemicConfidenceFromSource(args: {
  source?: string | null;
  sampleCount?: number | null;
}): EpistemicConfidence {
  const src = String(args.source ?? '')
    .trim()
    .toUpperCase();
  const n =
    typeof args.sampleCount === 'number' &&
    Number.isFinite(args.sampleCount) &&
    args.sampleCount >= 0
      ? Math.floor(args.sampleCount)
      : null;
  if (src === 'MANUAL' || src === 'CUSTOM' || src === 'CUSTOM_ABSOLUTE') {
    return 'HIGH';
  }
  if (src === 'WHAT_IF_OVERRIDE') {
    return 'MEDIUM';
  }
  if (src === 'AUTO') {
    if (n !== null && n <= 1) return 'LOW';
    if (n !== null && n >= 3) return 'HIGH';
    return 'MEDIUM';
  }
  if (
    src === 'ESTIMATED' ||
    src === 'ESTIMATED_MAX_HR' ||
    src === 'DERIVED_HR_RESERVE' ||
    src === 'MODEL_ESTIMATE' ||
    src === 'REFERENCE'
  ) {
    return 'LOW';
  }
  return 'MEDIUM';
}

export function formatCompactAnchorString(args: {
  metric?: string | null;
  value?: number | null;
  unit?: string | null;
  displayValue?: string | null;
  source?: string | null;
  sampleCount?: number | null;
  confidence?: EpistemicConfidence | null;
}): string | undefined {
  const metric = sanitizeEpistemicText(args.metric);
  const display = sanitizeEpistemicText(args.displayValue);
  const valuePart =
    display ??
    (typeof args.value === 'number' && Number.isFinite(args.value)
      ? `${Math.round(args.value * 10) / 10}${args.unit ? ` ${args.unit}` : ''}`
      : undefined);

  if (!metric && !valuePart) return undefined;
  const head = [metric, valuePart].filter(Boolean).join(' ');

  const qualifiers: string[] = [];
  const src = sanitizeEpistemicText(args.source);
  if (src) qualifiers.push(src);
  if (
    typeof args.sampleCount === 'number' &&
    Number.isFinite(args.sampleCount) &&
    args.sampleCount > 0
  ) {
    qualifiers.push(`n=${Math.floor(args.sampleCount)}`);
  }
  if (args.confidence) {
    qualifiers.push(args.confidence);
  }
  const combined =
    qualifiers.length > 0 ? `${head} (${qualifiers.join(', ')})` : head;
  return sanitizeEpistemicText(combined);
}

export function buildCompactEpistemicHeader(
  input: CompactEpistemicHeaderInput,
): CompactEpistemicHeader {
  const source = sanitizeEpistemicText(input.source);
  const basis = sanitizeEpistemicText(input.basis);
  const anchor = sanitizeEpistemicText(input.anchor);
  const anchorDriftedTo = sanitizeEpistemicText(input.anchorDriftedTo);
  const unitSystem = normalizeEpistemicUnitSystem(input.unitSystem);

  const truncation: CompactTruncationMeta | undefined =
    input.truncation &&
    (input.truncation.truncated === true ||
      input.truncation.total > input.truncation.returned)
      ? {
          total: Math.max(0, Math.floor(input.truncation.total)),
          returned: Math.max(0, Math.floor(input.truncation.returned)),
          truncated: true,
        }
      : undefined;

  const header: CompactEpistemicHeader = {
    tier: input.tier,
    ...(source ? { source } : {}),
    ...(basis ? { basis } : {}),
    ...(input.confidence ? { confidence: input.confidence } : {}),
    ...(anchor ? { anchor } : {}),
    ...(anchorDriftedTo ? { anchorDriftedTo } : {}),
    ...(unitSystem ? { unitSystem } : {}),
    ...(input.notLabComparable ? { notLabComparable: true as const } : {}),
    ...(truncation ? { truncation } : {}),
  };

  // Enforce the strict <= 65 token (<= 260 JSON char) budget even when every
  // optional field is populated simultaneously: drop redundant fields that are
  // already encoded inside `anchor`, then trim long string values if needed.
  if (
    JSON.stringify({ epistemic: header }).length > COMPACT_EPISTEMIC_MAX_CHARS
  ) {
    if (
      header.anchor &&
      header.source &&
      header.anchor.includes(header.source)
    ) {
      delete header.source;
    }
  }
  if (
    JSON.stringify({ epistemic: header }).length > COMPACT_EPISTEMIC_MAX_CHARS
  ) {
    if (header.anchor && header.basis && header.anchor.includes(header.basis)) {
      delete header.basis;
    }
  }
  if (
    JSON.stringify({ epistemic: header }).length > COMPACT_EPISTEMIC_MAX_CHARS
  ) {
    if (
      header.anchor &&
      header.confidence &&
      header.anchor.includes(header.confidence)
    ) {
      delete header.confidence;
    }
  }
  if (
    JSON.stringify({ epistemic: header }).length > COMPACT_EPISTEMIC_MAX_CHARS
  ) {
    if (header.anchor && header.anchor.length > 36) {
      header.anchor = header.anchor.slice(0, 36);
    }
    if (header.anchorDriftedTo && header.anchorDriftedTo.length > 28) {
      header.anchorDriftedTo = header.anchorDriftedTo.slice(0, 28);
    }
  }
  if (
    JSON.stringify({ epistemic: header }).length > COMPACT_EPISTEMIC_MAX_CHARS
  ) {
    delete header.unitSystem;
  }
  if (
    JSON.stringify({ epistemic: header }).length > COMPACT_EPISTEMIC_MAX_CHARS
  ) {
    delete header.basis;
    delete header.source;
  }

  return header;
}

/**
 * Deterministic token estimate for a compact epistemic header payload
 * (conservative 4 chars/token heuristic matching runtime budget guards).
 */
export function estimateCompactHeaderTokens(
  header: CompactEpistemicHeader,
): number {
  const serialized = JSON.stringify({ epistemic: header });
  return Math.ceil(serialized.length / 4);
}

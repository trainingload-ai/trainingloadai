import { readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { extname, relative, resolve } from 'node:path';

/**
 * Anti-regression style guard for Plan A (Pure Neutral Tailark Zinc, borderless, 4px spacing, min 12px font).
 * Mirrors check-color-usage.mjs: scans application authoring sources and rejects:
 *  1. Decorative border / divide classes (allowing resets, focus rings, table layout, and documented allowlist entries).
 *  2. Arbitrary pixel/rem font sizes (text-[Npx] / text-[Nrem]).
 *  3. Half-step spacing tokens (0.5 / 1.5 / 2.5 / 3.5) on padding, margin, gap, space, and inset/offset utilities.
 */

// Pending Phase 3 batches still being cleaned up in parallel.
// Remove each group once its batch lands to enforce full-repo coverage.
export const PENDING_BATCH_EXCLUDES = [
  {
    batch: 'Batch 3 (plan / workout)',
    prefixes: [
      'components/plan/',
      'components/workout/',
      'app/[locale]/(main)/plan/',
      'app/[locale]/(main)/plans/',
    ],
  },
  {
    batch: 'Batch 5 (AI Coach)',
    prefixes: [
      'app/[locale]/(main)/ai-coach/',
      'app/[locale]/(main)/coach/',
      'components/coach-panel/',
      'components/ai-elements/',
      'components/ai-consent/',
    ],
  },
];

// Explicit, documented per-file allowlist for non-decorative or geometry-critical styles.
export const STYLE_GUARD_ALLOWLIST = [
  {
    fileSuffix: 'components/ui/chart.tsx',
    rule: 'border',
    pattern: /border-\[1\.5px\]\s+border-dashed/,
    reason: 'Recharts legend dashed-line series swatch (uses dynamic series indicator color, not a container border).',
  },
  {
    fileSuffix: 'components/mobile-app/components/MobileMeActivityFeed.tsx',
    rule: 'border',
    pattern: /animate-spin\s+rounded-full\s+border-2\s+border-muted-foreground\/30\s+border-t-muted-foreground/,
    reason: 'Circular CSS loading spinner indicator (not a decorative container border).',
  },
  {
    fileSuffix: 'app/[locale]/(main)/activities/[activityId]/components/timeline/activity-timeline.tsx',
    rule: 'half-step-spacing',
    pattern: /(?:-?top-2\.5)/,
    reason: 'Precision chart axis tick vertical offset on the activity timeline ruler.',
  },
];

const ALLOWED_BORDER_TOKENS = new Set([
  'border-0',
  'border-none',
  'border-transparent',
  'border-t-0',
  'border-b-0',
  'border-l-0',
  'border-r-0',
  'border-s-0',
  'border-e-0',
  'border-x-0',
  'border-y-0',
  'border-collapse',
  'border-separate',
  'border-box',
  'border-radius',
  'divide-x-0',
  'divide-y-0',
]);

function isAllowedBorderToken(token) {
  if (ALLOWED_BORDER_TOKENS.has(token)) return true;
  if (/^border-spacing(?:-[xy])?-[\w.[\]]+$/.test(token)) return true;
  return false;
}

const BORDER_TOKEN_RE =
  /(?:^|[\s"'`:])(border(?:-(?:[trblsexy]|(?:\d+(?:\.\d+)?)|\[[^\]]+\]|[a-z]+(?:-[a-z0-9]+)*(?:\/\d+)?))?|divide-[xy](?:-[a-z0-9/[\]]+)?)(?=$|[\s"'`,;})])/g;

const ARBITRARY_FONT_SIZE_RE =
  /(?:^|[\s"'`:])(text-\[\d+(?:\.\d+)?(?:px|rem)\])(?=$|[\s"'`,;})])/g;

const HALF_STEP_SPACING_RE =
  /(?:^|[\s"'`:])(-?(?:p|px|py|pt|pb|pl|pr|ps|pe|m|mx|my|mt|mb|ml|mr|ms|me|gap|gap-x|gap-y|space-x|space-y|inset|inset-x|inset-y|top|bottom|left|right|start|end)-(?:0\.5|1\.5|2\.5|3\.5))(?=$|[\s"'`,;})])/g;

function normalizePosix(value) {
  return value.replaceAll('\\', '/');
}

function isAllowlisted(normalizedPath, rule, line) {
  return STYLE_GUARD_ALLOWLIST.some(
    (entry) =>
      entry.rule === rule &&
      normalizedPath.endsWith(entry.fileSuffix) &&
      entry.pattern.test(line),
  );
}

export function scanSourceLine(line, normalizedPath) {
  if (/^\s*(?:\/\/|\*|\/\*)/.test(line)) return [];
  const violations = [];

  for (const match of line.matchAll(BORDER_TOKEN_RE)) {
    const token = match[1];
    const tokenIndex = match.index + match[0].indexOf(token);
    // Skip CSS custom properties (--color-border, --normal-border), member access (.border), or JS/CSS property keys (border:)
    if (tokenIndex > 0 && (line[tokenIndex - 1] === '-' || line[tokenIndex - 1] === '.')) continue;
    if (line[tokenIndex + token.length] === ':') continue;
    if (isAllowedBorderToken(token)) continue;
    if (isAllowlisted(normalizedPath, 'border', line)) continue;
    violations.push({ rule: 'border', token });
  }

  for (const match of line.matchAll(ARBITRARY_FONT_SIZE_RE)) {
    const token = match[1];
    if (isAllowlisted(normalizedPath, 'arbitrary-font-size', line)) continue;
    violations.push({ rule: 'arbitrary-font-size', token });
  }

  for (const match of line.matchAll(HALF_STEP_SPACING_RE)) {
    const token = match[1];
    const tokenIndex = match.index + match[0].indexOf(token);
    if (tokenIndex > 0 && line[tokenIndex - 1] === '-') continue;
    if (isAllowlisted(normalizedPath, 'half-step-spacing', line)) continue;
    violations.push({ rule: 'half-step-spacing', token });
  }

  return violations;
}

function matchPendingBatch(relFromRoot) {
  const normalized = normalizePosix(relFromRoot);
  for (const group of PENDING_BATCH_EXCLUDES) {
    if (group.prefixes.some((prefix) => normalized.startsWith(prefix))) {
      return group.batch;
    }
  }
  return null;
}

async function collectFiles(directory, out) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const fullPath = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      await collectFiles(fullPath, out);
    } else if (
      ['.ts', '.tsx', '.js', '.jsx'].includes(extname(fullPath)) &&
      !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(fullPath) &&
      !fullPath.endsWith('.d.ts')
    ) {
      out.push(fullPath);
    }
  }
}

async function runCli() {
  const args = process.argv.slice(2);
  const reportIndex = args.indexOf('--report-json');
  const reportPath = reportIndex >= 0 ? args.splice(reportIndex, 2)[1] : null;
  if (reportIndex >= 0 && !reportPath) {
    throw new Error('--report-json requires an output path');
  }
  const strictIndex = args.indexOf('--include-pending');
  const includePending = strictIndex >= 0;
  if (includePending) args.splice(strictIndex, 1);

  const roots = args.map((value) => resolve(value));
  if (!roots.length) {
    throw new Error('Pass one or more application source directories');
  }

  const collected = [];
  for (const root of roots) {
    const info = await stat(root);
    if (info.isDirectory()) {
      const files = [];
      await collectFiles(root, files);
      for (const file of files) {
        collected.push({ root, file });
      }
    } else {
      collected.push({ root: resolve(root, '..'), file: root });
    }
  }

  const seen = new Set();
  const failures = [];
  const report = [];
  const skippedByBatch = new Map();

  const resolvedEntries = (
    await Promise.all(
      collected.map(async ({ root, file }) => ({
        root: await realpath(root),
        file: await realpath(file),
      })),
    )
  ).sort((a, b) => a.file.localeCompare(b.file));

  for (const { root, file } of resolvedEntries) {
    if (seen.has(file)) continue;
    seen.add(file);

    const relFromRoot = normalizePosix(relative(root, file));
    const relFromCwd = normalizePosix(relative(process.cwd(), file));

    if (!includePending) {
      const pendingBatch = matchPendingBatch(relFromRoot);
      if (pendingBatch) {
        skippedByBatch.set(pendingBatch, (skippedByBatch.get(pendingBatch) ?? 0) + 1);
        report.push({ file: relFromCwd, status: 'pending-batch-excluded', batch: pendingBatch, issues: 0 });
        continue;
      }
    }

    const source = await readFile(file, 'utf8');
    const lines = source.split('\n');
    const before = failures.length;

    for (const [index, line] of lines.entries()) {
      const violations = scanSourceLine(line, relFromCwd);
      if (violations.length) {
        const tags = violations.map((v) => `${v.rule}:${v.token}`).join(', ');
        failures.push(`${relFromCwd}:${index + 1} [${tags}]: ${line.trim()}`);
      }
    }

    report.push({
      file: relFromCwd,
      status: failures.length === before ? 'passed' : 'failed',
      issues: failures.length - before,
    });
  }

  if (reportPath) {
    await writeFile(resolve(reportPath), JSON.stringify(report, null, 2) + '\n');
  }

  const checkedCount = report.filter((entry) => entry.status !== 'pending-batch-excluded').length;
  const skippedSummary = [...skippedByBatch.entries()]
    .map(([batch, count]) => `${batch}: ${count} files`)
    .join('; ');

  if (failures.length) {
    console.error(
      'Plan A style guard violation: remove decorative borders/dividers (use surface/card/popover elevation + gap), arbitrary text-[Npx/rem] sizes (use text-caption/body/subheading/title/display/metric), and half-step spacings (0.5/1.5/2.5/3.5; use 4px grid).',
    );
    console.error(failures.join('\n'));
    if (skippedSummary) {
      console.error(`Pending batches not yet enforced: ${skippedSummary}`);
    }
    process.exitCode = 1;
  } else {
    console.log(
      `Style usage: ${checkedCount} application files checked, no Plan A style regressions.${
        skippedSummary ? ` (Pending batches not yet enforced: ${skippedSummary})` : ''
      }`,
    );
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (isMain) {
  await runCli();
}

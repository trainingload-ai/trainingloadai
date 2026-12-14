import { readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { extname, relative, resolve } from 'node:path';

/**
 * Anti-regression style guard for Plan A (Pure Neutral Tailark Zinc, borderless, 4px spacing, min 12px font).
 * Mirrors check-color-usage.mjs: scans all application authoring sources and rejects:
 *  1. Decorative border / divide classes (allowing resets, focus rings, table layout, explicit single-edge/row
 *     structural hairlines using border-divider / divide-divider, and documented allowlist entries).
 *  2. Arbitrary pixel/rem font sizes (text-[Npx] / text-[Nrem]).
 *  3. Half-step spacing tokens (0.5 / 1.5 / 2.5 / 3.5) on padding, margin, gap, space, and inset/offset utilities.
 */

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

const STRUCTURAL_BORDER_SIDES = new Set([
  'border-t',
  'border-b',
  'border-l',
  'border-r',
  'border-s',
  'border-e',
  'border-x',
  'border-y',
]);

const STRUCTURAL_DIVIDE_AXES = new Set([
  'divide-x',
  'divide-y',
]);

function isAllowedBorderToken(token) {
  if (ALLOWED_BORDER_TOKENS.has(token)) return true;
  if (/^border-spacing(?:-[xy])?-[\w.[\]]+$/.test(token)) return true;
  return false;
}

const BORDER_TOKEN_RE =
  /(?:^|[\s"'`:])(border(?:-(?:[trblsexy]|(?:\d+(?:\.\d+)?)|\[[^\]]+\]|[a-z]+(?:-[a-z0-9]+)*(?:\/\d+)?))?|divide-(?:[xy](?:-[a-z0-9/[\]]+)?|[a-z]+(?:-[a-z0-9]+)*(?:\/\d+)?))(?=$|[\s"'`,;})])/g;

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

  const borderTokens = [];
  for (const match of line.matchAll(BORDER_TOKEN_RE)) {
    const token = match[1];
    const tokenIndex = match.index + match[0].indexOf(token);
    // Skip CSS custom properties (--color-border, --normal-border), member access (.border), or JS/CSS property keys (border:)
    if (tokenIndex > 0 && (line[tokenIndex - 1] === '-' || line[tokenIndex - 1] === '.')) continue;
    if (line[tokenIndex + token.length] === ':') continue;
    borderTokens.push(token);
  }

  const hasBorderDivider = borderTokens.includes('border-divider');
  const hasDivideDivider = borderTokens.includes('divide-divider');
  const hasStructuralBorderSide = borderTokens.some((token) => STRUCTURAL_BORDER_SIDES.has(token));
  const hasStructuralDivideAxis = borderTokens.some((token) => STRUCTURAL_DIVIDE_AXES.has(token));

  for (const token of borderTokens) {
    if (isAllowedBorderToken(token)) continue;
    if (token === 'border-divider' && hasStructuralBorderSide) continue;
    if (STRUCTURAL_BORDER_SIDES.has(token) && hasBorderDivider) continue;
    if (token === 'divide-divider' && hasStructuralDivideAxis) continue;
    if (STRUCTURAL_DIVIDE_AXES.has(token) && hasDivideDivider) continue;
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

  const roots = args.map((value) => resolve(value));
  if (!roots.length) {
    throw new Error('Pass one or more application source directories');
  }

  const files = [];
  for (const root of roots) {
    const info = await stat(root);
    if (info.isDirectory()) {
      await collectFiles(root, files);
    } else {
      files.push(root);
    }
  }

  const uniqueFiles = [...new Set(await Promise.all(files.map((file) => realpath(file))))].sort();
  const failures = [];
  const report = [];

  for (const file of uniqueFiles) {
    const relFromCwd = normalizePosix(relative(process.cwd(), file));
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

  if (failures.length) {
    console.error(
      'Plan A style guard violation: remove decorative borders/dividers (use surface/card/popover elevation + gap), arbitrary text-[Npx/rem] sizes (use text-caption/body/subheading/title/display/metric), and half-step spacings (0.5/1.5/2.5/3.5; use 4px grid).',
    );
    console.error(failures.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(
      `Style usage: ${report.length} application files checked, no Plan A style regressions.`,
    );
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (isMain) {
  await runCli();
}

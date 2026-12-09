import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const checker = fileURLToPath(
  new URL('../scripts/check-style-usage.mjs', import.meta.url),
);

function runChecker(args) {
  return spawnSync(process.execPath, [checker, ...args], { encoding: 'utf8' });
}

test('style usage guard rejects decorative borders, arbitrary font sizes, and half-step spacing', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tl-style-usage-'));
  try {
    // Decorative borders and dividers are rejected
    for (const snippet of [
      '<div className="rounded-card border bg-card" />',
      '<div className="border-b border-border/60" />',
      '<div className="border-neutral-200 dark:border-neutral-700" />',
      '<div className="divide-y divide-border" />',
      '<div className="border-2 border-primary" />',
    ]) {
      await writeFile(join(directory, 'view.tsx'), snippet);
      const result = runChecker([directory]);
      assert.equal(result.status, 1, `expected failure for: ${snippet}`);
      assert.match(result.stderr, /\[border:/);
    }

    // Arbitrary font sizes are rejected
    for (const snippet of [
      '<span className="text-[10px] text-muted-foreground" />',
      '<span className="pc:text-[11px]" />',
      '<span className="text-[0.8rem]" />',
    ]) {
      await writeFile(join(directory, 'view.tsx'), snippet);
      const result = runChecker([directory]);
      assert.equal(result.status, 1, `expected failure for: ${snippet}`);
      assert.match(result.stderr, /\[arbitrary-font-size:/);
    }

    // Half-step spacings are rejected
    for (const snippet of [
      '<div className="px-2.5 py-1.5" />',
      '<div className="gap-1.5" />',
      '<div className="mt-0.5 space-y-2.5" />',
      '<div className="absolute -top-1.5 left-2.5" />',
      '<div className="before:inset-y-1.5 me-1.5" />',
    ]) {
      await writeFile(join(directory, 'view.tsx'), snippet);
      const result = runChecker([directory]);
      assert.equal(result.status, 1, `expected failure for: ${snippet}`);
      assert.match(result.stderr, /\[half-step-spacing:/);
    }

    // Clean Plan A styles, resets, focus rings, table layout, comments, and test files pass
    await writeFile(
      join(directory, 'view.tsx'),
      [
        '// border border-red-500 text-[10px] p-1.5 in comment is ignored',
        '<table className="w-full border-collapse border-separate border-spacing-y-1">',
        '  <tbody className="divide-y-0">',
        '    <tr className="rounded-card border-0 border-none border-transparent bg-card p-5 shadow-card focus-visible:ring-2 focus-visible:ring-ring">',
        '      <td className="px-3 py-2 text-caption text-muted-foreground gap-2 p-px" style={{ "--normal-border": "transparent" }}>OK</td>',
        '    </tr>',
        '  </tbody>',
        '</table>',
      ].join('\n'),
    );
    await writeFile(
      join(directory, 'view.test.tsx'),
      '<div className="border text-[10px] p-1.5" />',
    );
    const cleanResult = runChecker([directory]);
    assert.equal(cleanResult.status, 0, cleanResult.stderr);
    assert.match(cleanResult.stdout, /1 application files checked, no Plan A style regressions/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('style usage guard excludes pending batches by default with notice and enforces with --include-pending', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tl-style-pending-'));
  try {
    await mkdir(join(directory, 'components/plan'), { recursive: true });
    await mkdir(join(directory, 'app/[locale]/(main)/ai-coach'), { recursive: true });
    await writeFile(join(directory, 'clean.tsx'), '<div className="rounded-card bg-card p-5 shadow-card" />');
    await writeFile(
      join(directory, 'components/plan/pending.tsx'),
      '<div className="border text-[10px] gap-1.5" />',
    );
    await writeFile(
      join(directory, 'app/[locale]/(main)/ai-coach/pending.tsx'),
      '<div className="border-b p-2.5" />',
    );

    const defaultResult = runChecker([directory]);
    assert.equal(defaultResult.status, 0, defaultResult.stderr);
    assert.match(defaultResult.stdout, /Pending batches not yet enforced/);
    assert.match(defaultResult.stdout, /Batch 3/);
    assert.match(defaultResult.stdout, /Batch 5/);

    const strictResult = runChecker(['--include-pending', directory]);
    assert.equal(strictResult.status, 1);
    assert.match(strictResult.stderr, /components\/plan\/pending\.tsx/);
    assert.match(strictResult.stderr, /ai-coach\/pending\.tsx/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('style usage guard respects explicit allowlist entries', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tl-style-allow-'));
  try {
    await mkdir(join(directory, 'components/ui'), { recursive: true });
    await writeFile(
      join(directory, 'components/ui/chart.tsx'),
      'const cls = "w-0 border-[1.5px] border-dashed border-(--color-border) bg-transparent";',
    );
    const result = runChecker([directory]);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

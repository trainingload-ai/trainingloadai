import { editMemorySection } from './memory-section';

const validUntil = '2099-01-01T00:00:00.000Z';
const doc = {
  markdown: '## Goals\n- old\n## Context\n- tail\n',
  timing: [{ text: '- tail', validUntil }],
};

it('corrects one exact line without rewriting adjacent notes or their deadlines', () => {
  expect(
    editMemorySection(doc, 'Goals', {
      op: 'replace',
      before: '- old',
      after: '- new',
    }),
  ).toEqual({
    markdown: '## Goals\n- new\n## Context\n- tail\n',
    timing: doc.timing,
  });
});

it.each([
  ['## Goals\n- old\n## Goals', '- new'],
  ['## Goals\n- old\n- old', '- new'],
  ['## Goals\n- old\n- duplicate', '- duplicate'],
  ['## Goals\n- old', 'injected\n## Other'],
  ['## Goals\n- old', ' ## Other'],
  ['## Goals\n### Nested\n- old', '- new'],
  ['## Goals\n- old', '- old'],
])('rejects ambiguous or non-local replacements in %s', (markdown, after) => {
  expect(() =>
    editMemorySection({ markdown, timing: [] }, 'Goals', {
      op: 'replace',
      before: '- old',
      after,
    }),
  ).toThrow();
});

it('appends, schedules, corrects and removes one note without dropping another deadline', () => {
  const added = editMemorySection(doc, 'Goals', {
    op: 'append',
    after: '- added',
  });
  expect(added.markdown).toBe('## Goals\n- old\n- added\n## Context\n- tail\n');
  const timed = editMemorySection(added, 'Goals', {
    op: 'timing',
    before: '- added',
    timing: { validUntil },
  });
  expect(timed.markdown).toBe(added.markdown);
  expect(timed.timing).toContainEqual({ text: '- added', validUntil });
  const fixed = editMemorySection(timed, 'Goals', {
    op: 'replace',
    before: '- added',
    after: '- revised',
  });
  expect(fixed.timing).toContainEqual({ text: '- revised', validUntil });
  expect(
    editMemorySection(fixed, 'Goals', { op: 'delete', before: '- revised' }),
  ).toEqual(doc);
});

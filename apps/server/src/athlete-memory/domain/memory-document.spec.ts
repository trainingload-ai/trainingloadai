import {
  isMarkdownHeadingLine,
  isStructuralMemoryLine,
  refreshMemoryDocument,
  validateMemoryDocument,
  validateMemoryDocumentUpdate,
} from './memory-document';
import {
  ONBOARDING_BLOCK_END,
  ONBOARDING_BLOCK_START,
} from '@/onboarding/onboarding-memory-seeder';
import { MemoryValidationError } from './memory-time';

describe('Current document lifecycle', () => {
  it('removes expired travel without dropping an unrelated preference', () => {
    const result = refreshMemoryDocument(
      {
        markdown: '- Morning training\n- Away until Friday',
        timing: [
          {
            text: '- Away until Friday',
            validUntil: '2026-12-04T23:59:59+08:00',
          },
        ],
      },
      new Date('2026-12-09T00:00:00Z'),
    );
    expect(result.markdown).toBe('- Morning training');
    expect(result.timing).toEqual([]);
  });
  it('marks unresolved pain for confirmation instead of assuming recovery', () => {
    const result = refreshMemoryDocument(
      {
        markdown: '- Foot pain',
        timing: [{ text: '- Foot pain', reviewAfter: '2026-12-01T00:00:00Z' }],
      },
      new Date('2026-12-09T00:00:00Z'),
    );
    expect(result.markdown).toContain('Foot pain');
    expect(result.markdown).toContain('needs confirmation');
    expect(
      refreshMemoryDocument(result, new Date('2026-12-10T00:00:00Z')),
    ).toEqual(result);
  });
  it('retains text explicitly changed by the user when the old timing rule no longer matches', () => {
    expect(
      refreshMemoryDocument(
        {
          markdown: '- Trip cancelled',
          timing: [
            { text: '- Trip Friday', validUntil: '2026-12-01T00:00:00Z' },
          ],
        },
        new Date('2026-12-09T00:00:00Z'),
      ).markdown,
    ).toBe('- Trip cancelled');
  });
  it('allows an empty document and rejects invisible NUL characters', () => {
    expect(validateMemoryDocument({ markdown: '', timing: [] }).markdown).toBe(
      '',
    );
    expect(() =>
      validateMemoryDocument({ markdown: '\u0000', timing: [] }),
    ).toThrow();
  });
  it('retains expiry for unchanged lines even when the model omits that metadata', () => {
    const prior = {
      markdown: '- Travel',
      timing: [{ text: '- Travel', validUntil: '2026-12-20T00:00:00Z' }],
    };
    const result = validateMemoryDocumentUpdate(
      {
        markdown: '- Travel\n- Morning workouts',
        timing: [],
        lineage: [
          {
            text: '- Morning workouts',
            previousLines: [],
            usesSourceMessage: true,
          },
        ],
      },
      prior,
    );
    expect(result.timing).toEqual([
      { text: '- Travel', validUntil: '2026-12-20T00:00:00.000Z' },
    ]);
  });

  it('normalizes CRLF/CR line endings, trailing whitespace, and unique missing "- " prefixes back into canonical lineage', () => {
    const previous = {
      markdown:
        '# Athlete memory\r\n\r\n- Prefers morning runs\r\n- Left calf tight',
      timing: [
        { text: '- Left calf tight', reviewAfter: '2026-12-20T00:00:00Z' },
      ],
    };
    const result = validateMemoryDocumentUpdate(
      {
        markdown:
          '# Athlete memory\r\n\r\n- Prefers evening runs\r\n- Left calf tight\r- Target race: Autumn Marathon',
        timing: [
          {
            text: '- Left calf tight\r',
            reviewAfter: '2026-12-20T00:00:00+08:00',
          },
        ],
        lineage: [
          {
            text: '  Prefers evening runs  ',
            previousLines: ['  Prefers morning runs '],
            usesSourceMessage: true,
          },
          {
            text: '- Target race: Autumn Marathon  ',
            previousLines: [],
            usesSourceMessage: true,
          },
        ],
      },
      previous,
    );

    expect(result.markdown).not.toContain('\r');
    expect(result.markdown).toBe(
      '# Athlete memory\n\n- Prefers evening runs\n- Left calf tight\n- Target race: Autumn Marathon',
    );
    expect(result.timing).toEqual([
      {
        text: '- Left calf tight',
        reviewAfter: '2026-12-19T16:00:00.000Z',
      },
    ]);
    expect(result.timing[0]?.text).not.toMatch(/[\r\n]/);
    expect(result.lineage).toEqual([
      {
        text: '- Prefers evening runs',
        previousLines: ['- Prefers morning runs'],
        usesSourceMessage: true,
      },
      {
        text: '- Target race: Autumn Marathon',
        previousLines: [],
        usesSourceMessage: true,
      },
    ]);
  });

  it('accepts trailing CR/CRLF on single-line lineage entries while still rejecting multi-line text with internal newlines', () => {
    const previous =
      '# Athlete memory\n\n- Prefers morning runs\n- Runs 5 days per week';
    const result = validateMemoryDocumentUpdate(
      {
        markdown:
          '# Athlete memory\n\n- Prefers evening runs\n- Runs 5 days per week',
        timing: [],
        lineage: [
          {
            text: '- Prefers evening runs\r\n',
            previousLines: ['- Prefers morning runs\r'],
            usesSourceMessage: true,
          },
        ],
      },
      previous,
    );

    expect(result.lineage).toEqual([
      {
        text: '- Prefers evening runs',
        previousLines: ['- Prefers morning runs'],
        usesSourceMessage: true,
      },
    ]);

    let targetErr: unknown;
    try {
      validateMemoryDocumentUpdate(
        {
          markdown:
            '# Athlete memory\n\n- Prefers evening runs\n- Runs 5 days per week',
          timing: [],
          lineage: [
            {
              text: '- Prefers evening runs\n- Runs 5 days per week',
              previousLines: ['- Prefers morning runs'],
              usesSourceMessage: true,
            },
          ],
        },
        previous,
      );
    } catch (err) {
      targetErr = err;
    }
    expect(targetErr).toBeInstanceOf(MemoryValidationError);
    expect((targetErr as MemoryValidationError).code).toBe(
      'UNKNOWN_TARGET_LINE',
    );

    let previousErr: unknown;
    try {
      validateMemoryDocumentUpdate(
        {
          markdown:
            '# Athlete memory\n\n- Prefers evening runs\n- Runs 5 days per week',
          timing: [],
          lineage: [
            {
              text: '- Prefers evening runs',
              previousLines: [
                '- Prefers morning runs\r\n- Runs 5 days per week',
              ],
              usesSourceMessage: true,
            },
          ],
        },
        previous,
      );
    } catch (err) {
      previousErr = err;
    }
    expect(previousErr).toBeInstanceOf(MemoryValidationError);
    expect((previousErr as MemoryValidationError).code).toBe(
      'UNKNOWN_PREVIOUS_LINE',
    );
  });

  it('ignores harmless unchanged lines, deleted lines, blank previousLines, and idempotently merges duplicate target entries', () => {
    const previous =
      '# Athlete memory\n\n- Keep me unchanged\n- Old deleted goal\n- Fact A\n- Fact B';
    const result = validateMemoryDocumentUpdate(
      {
        markdown: '# Athlete memory\n\n- Keep me unchanged\n- Combined AB',
        timing: [],
        lineage: [
          // Harmless unchanged old line with empty previousLines & usesSourceMessage: false
          {
            text: '- Keep me unchanged',
            previousLines: [],
            usesSourceMessage: false,
          },
          // Harmless deleted old line
          {
            text: '- Old deleted goal',
            previousLines: ['- Old deleted goal'],
            usesSourceMessage: false,
          },
          // Duplicate target entry #1 with blank previousLines strings
          {
            text: 'Combined AB',
            previousLines: ['', '   ', '- Fact A'],
            usesSourceMessage: false,
          },
          // Duplicate target entry #2 adding second previousLine and usesSourceMessage: true
          {
            text: '- Combined AB',
            previousLines: ['Fact A', 'Fact B', ' '],
            usesSourceMessage: true,
          },
        ],
      },
      previous,
    );

    expect(result.lineage).toEqual([
      {
        text: '- Combined AB',
        previousLines: ['- Fact A', '- Fact B'],
        usesSourceMessage: true,
      },
    ]);
  });

  it('matches previousLines across the applyReadRefresh confirmation suffix window', () => {
    const refreshedPrevious =
      '# Athlete memory\n\n- Left knee pain _(status needs confirmation as of 2026-12-19)_';
    const result = validateMemoryDocumentUpdate(
      {
        markdown: '# Athlete memory\n\n- Left knee pain resolved as of Dec 20',
        timing: [],
        lineage: [
          {
            text: '- Left knee pain resolved as of Dec 20',
            previousLines: ['Left knee pain'],
            usesSourceMessage: true,
          },
        ],
      },
      refreshedPrevious,
    );

    expect(result.lineage).toEqual([
      {
        text: '- Left knee pain resolved as of Dec 20',
        previousLines: [
          '- Left knee pain _(status needs confirmation as of 2026-12-19)_',
        ],
        usesSourceMessage: true,
      },
    ]);
  });

  it('strictly rejects invalid lineage references with sanitized error codes and never leaks document prose in error.message', () => {
    const secretPrevious = '- Secret medical detail: torn meniscus 2026';
    const secretNext = '- Secret updated marathon goal 2:45';
    const secretChatQuote = 'I told my doctor about my secret knee surgery';

    const expectSanitizedError = (
      fn: () => unknown,
      expectedCode: string,
      expectedSnippet: string,
    ) => {
      let caught: unknown;
      try {
        fn();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(MemoryValidationError);
      const err = caught as MemoryValidationError;
      expect(err.code).toBe(expectedCode);
      expect(err.message).toContain(`code=${expectedCode}`);
      expect(err.message).toContain(expectedSnippet);
      expect(err.message).not.toContain('Secret');
      expect(err.message).not.toContain('meniscus');
      expect(err.message).not.toContain('surgery');
      expect(err.validationFeedback).toBeTruthy();
    };

    // 1. Unknown previousLines (chat history quote / invented line)
    expectSanitizedError(
      () =>
        validateMemoryDocumentUpdate(
          {
            markdown: secretNext,
            timing: [],
            lineage: [
              {
                text: secretNext,
                previousLines: [secretChatQuote],
                usesSourceMessage: true,
              },
            ],
          },
          secretPrevious,
        ),
      'UNKNOWN_PREVIOUS_LINE',
      'index=0, previousIndex=0',
    );

    // 2. Duplicate target line cannot smuggle an invalid previousLine in either entry
    expectSanitizedError(
      () =>
        validateMemoryDocumentUpdate(
          {
            markdown: secretNext,
            timing: [],
            lineage: [
              {
                text: secretNext,
                previousLines: [secretPrevious],
                usesSourceMessage: true,
              },
              {
                text: secretNext,
                previousLines: [secretChatQuote],
                usesSourceMessage: false,
              },
            ],
          },
          secretPrevious,
        ),
      'UNKNOWN_PREVIOUS_LINE',
      'index=1, previousIndex=0',
    );

    // 3. Ungrounded new non-heading fact (usesSourceMessage: false & previousLines: [])
    expectSanitizedError(
      () =>
        validateMemoryDocumentUpdate(
          {
            markdown: `${secretPrevious}\n${secretNext}`,
            timing: [],
            lineage: [
              {
                text: secretNext,
                previousLines: [],
                usesSourceMessage: false,
              },
            ],
          },
          secretPrevious,
        ),
      'UNGROUNDED_NEW_LINE',
      'index=0',
    );

    // 4. Non-string element inside previousLines is still rejected
    expectSanitizedError(
      () =>
        validateMemoryDocumentUpdate(
          {
            markdown: secretNext,
            timing: [],
            lineage: [
              {
                text: secretNext,
                previousLines: [123 as unknown as string],
                usesSourceMessage: true,
              },
            ],
          },
          secretPrevious,
        ),
      'INVALID_PREVIOUS_LINES_TYPE',
      'index=0, previousIndex=0',
    );

    // 5. Ambiguous non-unique trimmed / prefix match is strictly rejected
    expectSanitizedError(
      () =>
        validateMemoryDocumentUpdate(
          {
            markdown: secretNext,
            timing: [],
            lineage: [
              {
                text: secretNext,
                previousLines: ['Secret duplicate line'],
                usesSourceMessage: true,
              },
            ],
          },
          '- Secret duplicate line\n- Secret duplicate line ',
        ),
      'UNKNOWN_PREVIOUS_LINE',
      'index=0, previousIndex=0',
    );

    // 6. Unknown target line (neither in current nor deleted from previous)
    expectSanitizedError(
      () =>
        validateMemoryDocumentUpdate(
          {
            markdown: secretNext,
            timing: [],
            lineage: [
              {
                text: '- Secret hallucinated line',
                previousLines: [],
                usesSourceMessage: true,
              },
            ],
          },
          secretPrevious,
        ),
      'UNKNOWN_TARGET_LINE',
      'index=0',
    );

    // 7. Missing lineage for a changed line
    expectSanitizedError(
      () =>
        validateMemoryDocumentUpdate(
          {
            markdown: `${secretPrevious}\n${secretNext}`,
            timing: [],
            lineage: [],
          },
          secretPrevious,
        ),
      'MISSING_LINEAGE_FOR_CHANGED_LINE',
      'missingCount=1',
    );
  });

  describe('Markdown heading lineage exemption', () => {
    const TEMPLATE_HEADINGS = [
      '# Athlete memory',
      '## Training background',
      '## Preferences and regular constraints',
      '## Current goals',
      '## Recent context',
    ];

    it('identifies ATX Markdown headings consistently via isMarkdownHeadingLine', () => {
      expect(isMarkdownHeadingLine('# Athlete memory')).toBe(true);
      expect(isMarkdownHeadingLine('  ## Recent context')).toBe(true);
      expect(isMarkdownHeadingLine('######\tDeep heading')).toBe(true);
      expect(isMarkdownHeadingLine('#NoSpace')).toBe(false);
      expect(isMarkdownHeadingLine('####### Seven hashes')).toBe(false);
      expect(isMarkdownHeadingLine('- Prefers morning runs')).toBe(false);
    });

    it('auto-fills empty lineage for all 5 template headings when initializing from an empty document', () => {
      const markdown = [
        '# Athlete memory',
        '',
        '## Training background',
        '',
        '## Preferences and regular constraints',
        '- Prefers morning runs',
        '',
        '## Current goals',
        '',
        '## Recent context',
      ].join('\n');

      const result = validateMemoryDocumentUpdate(
        {
          markdown,
          timing: [],
          lineage: [
            {
              text: '- Prefers morning runs',
              previousLines: [],
              usesSourceMessage: true,
            },
          ],
        },
        '',
      );

      expect(result.markdown).toBe(markdown);
      expect(result.lineage).toHaveLength(6);
      expect(result.lineage).toEqual(
        expect.arrayContaining([
          {
            text: '- Prefers morning runs',
            previousLines: [],
            usesSourceMessage: true,
          },
          ...TEMPLATE_HEADINGS.map((heading) => ({
            text: heading,
            previousLines: [],
            usesSourceMessage: false,
          })),
        ]),
      );
    });

    it('auto-fills empty lineage when incrementally adding a new section heading', () => {
      const previous = [
        '# Athlete memory',
        '',
        '## Current goals',
        '- Goal A',
      ].join('\n');
      const next = [
        '# Athlete memory',
        '',
        '## Current goals',
        '- Goal A',
        '',
        '## Recent context',
        '- Traveling until Friday',
      ].join('\n');

      const result = validateMemoryDocumentUpdate(
        {
          markdown: next,
          timing: [],
          lineage: [
            {
              text: '- Traveling until Friday',
              previousLines: [],
              usesSourceMessage: true,
            },
          ],
        },
        previous,
      );

      expect(result.lineage).toEqual([
        {
          text: '- Traveling until Friday',
          previousLines: [],
          usesSourceMessage: true,
        },
        {
          text: '## Recent context',
          previousLines: [],
          usesSourceMessage: false,
        },
      ]);
    });

    it('still rejects missing non-heading bullet lineage with missingCount=1 (excluding the 5 headings) and without leaking prose', () => {
      const markdown = [
        '# Athlete memory',
        '',
        '## Training background',
        '- Secret omitted medical history',
        '',
        '## Preferences and regular constraints',
        '- Prefers morning runs',
        '',
        '## Current goals',
        '',
        '## Recent context',
      ].join('\n');

      let caught: unknown;
      try {
        validateMemoryDocumentUpdate(
          {
            markdown,
            timing: [],
            lineage: [
              {
                text: '- Prefers morning runs',
                previousLines: [],
                usesSourceMessage: true,
              },
            ],
          },
          '',
        );
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(MemoryValidationError);
      const err = caught as MemoryValidationError;
      expect(err.code).toBe('MISSING_LINEAGE_FOR_CHANGED_LINE');
      expect(err.message).toContain('missingCount=1');
      expect(err.message).not.toContain('missingCount=6');
      expect(err.message).not.toContain('Secret');
      expect(err.message).not.toContain('medical');
      expect(err.validationFeedback).toContain(
        '1 new or rewritten non-heading line(s) in markdown are missing from lineage.',
      );
    });

    it('remains backward compatible with explicit heading lineage without producing duplicate entries', () => {
      const previous = [
        '# Athlete memory',
        '',
        '## Training background',
        '- Runs 40 km/week',
      ].join('\n');
      const next = [
        '# Athlete memory',
        '',
        '## Training background',
        '- Runs 40 km/week',
        '',
        '## Current goals',
        '- Target sub-3:30 marathon',
      ].join('\n');

      const result = validateMemoryDocumentUpdate(
        {
          markdown: next,
          timing: [],
          lineage: [
            {
              text: '## Current goals',
              previousLines: [],
              usesSourceMessage: false,
            },
            {
              text: '- Target sub-3:30 marathon',
              previousLines: [],
              usesSourceMessage: true,
            },
          ],
        },
        previous,
      );

      expect(result.lineage).toEqual([
        {
          text: '## Current goals',
          previousLines: [],
          usesSourceMessage: false,
        },
        {
          text: '- Target sub-3:30 marathon',
          previousLines: [],
          usesSourceMessage: true,
        },
      ]);
    });
  });

  describe('Managed structural comment exemption, sanitized category counts, and validationFeedback', () => {
    it('identifies only ATX headings and exact managed onboarding markers via isStructuralMemoryLine', () => {
      expect(isStructuralMemoryLine('# Athlete memory')).toBe(true);
      expect(isStructuralMemoryLine(ONBOARDING_BLOCK_START)).toBe(true);
      expect(isStructuralMemoryLine(`  ${ONBOARDING_BLOCK_END}  `)).toBe(true);

      // Arbitrary HTML comments must never bypass lineage validation.
      expect(isStructuralMemoryLine('<!-- user note -->')).toBe(false);
      expect(
        isStructuralMemoryLine(`${ONBOARDING_BLOCK_START} trailing text`),
      ).toBe(false);
      expect(isStructuralMemoryLine('<!-- onboarding:v2:start -->')).toBe(
        false,
      );
      expect(isStructuralMemoryLine('- Prefers morning runs')).toBe(false);
    });

    it('exempts managed onboarding markers in both MISSING_LINEAGE_FOR_CHANGED_LINE and UNGROUNDED_NEW_LINE', () => {
      const markdown = [
        '# Athlete memory',
        '',
        '## Training background',
        ONBOARDING_BLOCK_START,
        '- Training experience level: Intermediate.',
        ONBOARDING_BLOCK_END,
      ].join('\n');

      // Omitted from lineage -> auto-synthesized with empty provenance.
      const autoSynthesized = validateMemoryDocumentUpdate(
        {
          markdown,
          timing: [],
          lineage: [
            {
              text: '- Training experience level: Intermediate.',
              previousLines: [],
              usesSourceMessage: true,
            },
          ],
        },
        '# Athlete memory\n\n## Training background',
      );

      expect(autoSynthesized.lineage).toEqual(
        expect.arrayContaining([
          {
            text: '- Training experience level: Intermediate.',
            previousLines: [],
            usesSourceMessage: true,
          },
          {
            text: ONBOARDING_BLOCK_START,
            previousLines: [],
            usesSourceMessage: false,
          },
          {
            text: ONBOARDING_BLOCK_END,
            previousLines: [],
            usesSourceMessage: false,
          },
        ]),
      );

      // Explicitly provided with empty provenance -> not rejected as UNGROUNDED_NEW_LINE.
      const explicitMarkers = validateMemoryDocumentUpdate(
        {
          markdown,
          timing: [],
          lineage: [
            {
              text: ONBOARDING_BLOCK_START,
              previousLines: [],
              usesSourceMessage: false,
            },
            {
              text: '- Training experience level: Intermediate.',
              previousLines: [],
              usesSourceMessage: true,
            },
            {
              text: ONBOARDING_BLOCK_END,
              previousLines: [],
              usesSourceMessage: false,
            },
          ],
        },
        '# Athlete memory\n\n## Training background',
      );

      expect(explicitMarkers.lineage).toHaveLength(3);
    });

    it('rejects unmanaged HTML comments and reports exact sanitized structural counts without leaking prose PII', () => {
      const secretComment = '<!-- secret ungrounded medical note -->';
      const secretBulletDash = '- Secret marathon target 2:49';
      const secretBulletStar = '* Secret weekly mileage 95 km';
      const secretOther = 'Secret freeform knee surgery note';

      const markdown = [
        '# Athlete memory',
        '',
        '## Training background',
        ONBOARDING_BLOCK_START,
        ONBOARDING_BLOCK_END,
        secretComment,
        secretBulletDash,
        secretBulletStar,
        secretOther,
      ].join('\n');

      let caught: unknown;
      try {
        validateMemoryDocumentUpdate(
          {
            markdown,
            timing: [],
            lineage: [],
          },
          '',
        );
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(MemoryValidationError);
      const err = caught as MemoryValidationError;
      expect(err.code).toBe('MISSING_LINEAGE_FOR_CHANGED_LINE');
      expect(err.message).toContain(
        'missingCount=4, headings=0, comments=1, bullets=2, other=1',
      );
      expect(err.message).not.toContain('secret');
      expect(err.message).not.toContain('Secret');
      expect(err.message).not.toContain('medical');
      expect(err.message).not.toContain('surgery');
      expect(err.message).not.toContain('marathon');

      // In-memory validationFeedback includes exact missing lines for LLM self-correction.
      expect(err.validationFeedback).toContain(secretComment);
      expect(err.validationFeedback).toContain(secretBulletDash);
      expect(err.validationFeedback).toContain(secretBulletStar);
      expect(err.validationFeedback).toContain(secretOther);

      // Unmanaged HTML comment explicitly passed without grounding is still rejected.
      let ungroundedErr: unknown;
      try {
        validateMemoryDocumentUpdate(
          {
            markdown: `# Athlete memory\n${secretComment}`,
            timing: [],
            lineage: [
              {
                text: secretComment,
                previousLines: [],
                usesSourceMessage: false,
              },
            ],
          },
          '# Athlete memory',
        );
      } catch (err2) {
        ungroundedErr = err2;
      }
      expect(ungroundedErr).toBeInstanceOf(MemoryValidationError);
      expect((ungroundedErr as MemoryValidationError).code).toBe(
        'UNGROUNDED_NEW_LINE',
      );
    });

    it('truncates validationFeedback missing-line previews to 8 lines (+N more) and <= 200 chars per line', () => {
      const longLine = `- Long secret fact ${'x'.repeat(240)}`;
      const extraLines = Array.from(
        { length: 9 },
        (_, idx) => `- Missing bullet #${idx + 2}`,
      );
      const allMissing = [longLine, ...extraLines];
      const markdown = ['# Athlete memory', ...allMissing].join('\n');

      let caught: unknown;
      try {
        validateMemoryDocumentUpdate(
          {
            markdown,
            timing: [],
            lineage: [],
          },
          '# Athlete memory',
        );
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(MemoryValidationError);
      const err = caught as MemoryValidationError;
      expect(err.code).toBe('MISSING_LINEAGE_FOR_CHANGED_LINE');
      expect(err.message).toContain(
        'missingCount=10, headings=0, comments=0, bullets=10, other=0',
      );
      expect(err.message).not.toContain('Long secret fact');

      const feedback = err.validationFeedback ?? '';
      expect(feedback).toContain('(+2 more)');
      expect(feedback).toContain('- Missing bullet #8');
      expect(feedback).not.toContain('- Missing bullet #9');
      expect(feedback).not.toContain('- Missing bullet #10');

      const previewLines = feedback
        .split('Missing lines:\n')[1]
        .split('\n')
        .map((line) => line.trim());
      // 8 preview lines + 1 "(+2 more)" footer line
      expect(previewLines).toHaveLength(9);
      expect(previewLines[0]?.length).toBeLessThanOrEqual(200);
      expect(previewLines[0]?.endsWith('…')).toBe(true);
      expect(previewLines[8]).toBe('(+2 more)');
    });
  });
});

import {
  refreshMemoryDocument,
  validateMemoryDocument,
  validateMemoryDocumentUpdate,
} from './memory-document';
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
});

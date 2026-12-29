import { aiToolError, buildAiTool, type AiToolDef } from '../tool.types';
import {
  extractFocusedDocExcerpt,
  isDocsServiceUnavailableResult,
  type DocsServiceUnavailableResult,
} from '../docs-index';

type Input = {
  ref: string;
  locale?: 'zh' | 'en';
  maxChars?: number;
  section?: string;
  query?: string;
};

type Output =
  | {
      id: string;
      locale: 'zh' | 'en';
      title: string;
      description?: string;
      url: string;
      slug: string;
      headings?: string[];
      content: string;
      truncated: boolean;
      returnedChars?: number;
      totalChars?: number;
      sourcePath: string;
    }
  | DocsServiceUnavailableResult;

export const docsGetTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'docs.get',
  description:
    'Get the Markdown content and section headings TOC of an official Trainingload.ai docs page by docs id, slug, or URL. Prefer 1 docs.search + 1–2 targeted docs.get calls (use section from headings if truncated), then answer directly without looping.',
  cost: 'low',
  searchHint: 'read official docs page',
  maxResultChars: 8_000,
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['ref'],
    properties: {
      ref: {
        type: 'string',
        description: 'Docs id, slug, or full URL returned by docs.search',
      },
      locale: {
        type: 'string',
        description: 'Optional locale override: zh or en',
      },
      maxChars: {
        type: 'number',
        description: 'Optional content cap, default 5000 (max 7400)',
      },
      section: {
        type: 'string',
        description:
          'Optional section heading or topic keyword to center the returned excerpt around',
      },
      query: {
        type: 'string',
        description:
          'Optional keyword query to locate the most relevant passage in a long document',
      },
    },
  },
  validateInput: async (_ctx, input) =>
    String(input?.ref ?? '').trim()
      ? { ok: true }
      : aiToolError('Missing docs ref', 'INVALID_INPUT'),
  summarizeForModel: ({ input, output, maxChars }) => {
    if (isDocsServiceUnavailableResult(output)) return output;
    const requestedCap =
      typeof input.maxChars === 'number' && Number.isFinite(input.maxChars)
        ? Math.floor(input.maxChars)
        : 5_000;
    const cap = Math.max(1_200, Math.min(requestedCap, maxChars - 600));
    const focus = input.section?.trim() || input.query?.trim() || undefined;
    const contentExcerpt = extractFocusedDocExcerpt(output.content, cap, focus);
    const totalChars =
      typeof output.totalChars === 'number' &&
      Number.isFinite(output.totalChars)
        ? Math.max(output.totalChars, output.content.length)
        : output.content.length;
    const returnedChars = contentExcerpt.length;
    const truncated =
      Boolean(output.truncated) ||
      output.content.length > cap ||
      returnedChars < totalChars;

    return {
      id: output.id,
      locale: output.locale,
      title: output.title,
      description: output.description,
      url: output.url,
      slug: output.slug,
      ...(Array.isArray(output.headings) && output.headings.length > 0
        ? { headings: output.headings }
        : {}),
      truncated,
      returnedChars,
      totalChars,
      contentExcerpt,
    };
  },
  execute: async (ctx, input) => ctx.coachTools.docsGet(ctx, input),
});

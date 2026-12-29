import { aiToolError, buildAiTool, type AiToolDef } from '../tool.types';
import {
  isDocsServiceUnavailableResult,
  type DocsServiceUnavailableResult,
} from '../docs-index';

type Input = {
  query: string;
  locale?: 'zh' | 'en';
  topK?: number;
  section?: string;
};

type Output =
  | {
      query: string;
      locale: 'zh' | 'en';
      items: Array<{
        id: string;
        title: string;
        description?: string;
        url: string;
        slug: string;
        score: number;
        snippet: string;
        sourcePath: string;
      }>;
    }
  | DocsServiceUnavailableResult;

export const docsSearchTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'docs.search',
  description:
    'Search official Trainingload.ai docs and metric guides. Use this for metric definitions, methodology, product rules, and FAQ-style explanations.',
  cost: 'low',
  searchHint: 'search official documentation',
  maxResultChars: 4_500,
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['query'],
    properties: {
      query: {
        type: 'string',
        description: 'Search query for the official docs',
      },
      locale: {
        type: 'string',
        description: 'zh or en. Defaults from current chat language.',
      },
      topK: { type: 'number', description: 'Max results, default 5, max 6' },
      section: {
        type: 'string',
        description:
          'Optional docs section prefix, for example metrics/pmc or metrics/power',
      },
    },
  },
  validateInput: async (_ctx, input) =>
    String(input?.query ?? '').trim()
      ? { ok: true }
      : aiToolError('Missing docs query', 'INVALID_INPUT'),
  summarizeForModel: ({ input, output }) => {
    if (isDocsServiceUnavailableResult(output)) return output;
    const cap = Math.max(
      1,
      Math.min(6, Math.floor(Number(input.topK ?? 5) || 5)),
    );
    const items = output.items.slice(0, cap).map((item) => ({
      id: item.id,
      title: item.title,
      description: item.description,
      url: item.url,
      slug: item.slug,
      score: item.score,
      snippet: item.snippet.slice(0, 260),
    }));
    return {
      query: output.query,
      locale: output.locale,
      totalMatched: output.items.length,
      returnedCount: items.length,
      itemCount: output.items.length,
      hasMore: output.items.length > items.length,
      items,
    };
  },
  execute: async (ctx, input) => ctx.coachTools.docsSearch(ctx, input),
});

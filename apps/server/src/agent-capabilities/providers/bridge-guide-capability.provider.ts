import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { MCP_STATIC_RESOURCES } from '../mcp-content.catalog';
import type {
  AgentCapabilityDefinition,
  AgentCapabilityProvider,
} from '../capability.types';

const BRIDGE_GUIDE_TOPICS = [
  'workout-dsl',
  'athlete-memory',
  'plan-sync',
  'training-metrics',
  'privacy-and-safety',
] as const;

type BridgeGuideTopic = (typeof BRIDGE_GUIDE_TOPICS)[number];

const RESOURCE_URI_BY_TOPIC: Record<BridgeGuideTopic, string> = {
  'workout-dsl': 'trainingload://guide/workout-dsl',
  'athlete-memory': 'trainingload://guide/athlete-memory',
  'plan-sync': 'trainingload://guide/plan-sync',
  'training-metrics': 'trainingload://guide/training-metrics',
  'privacy-and-safety': 'trainingload://guide/privacy-and-safety',
};

const bridgeGuideInputSchema = z
  .object({
    topic: z
      .enum(BRIDGE_GUIDE_TOPICS)
      .optional()
      .describe(
        'Optional guide topic to read in full. Omit to get the full topic index plus the workout-dsl quick-start guide.',
      ),
  })
  .strict();

const bridgeGuideIndexItemSchema = z.object({
  topic: z.enum(BRIDGE_GUIDE_TOPICS),
  uri: z.string(),
  title: z.string(),
  description: z.string(),
});

const bridgeGuideOutputSchema = z.object({
  topic: z.enum(BRIDGE_GUIDE_TOPICS),
  uri: z.string(),
  title: z.string(),
  markdown: z.string(),
  availableTopics: z.array(bridgeGuideIndexItemSchema),
});

function createBridgeGuideDefinition(): AgentCapabilityDefinition<
  typeof bridgeGuideInputSchema,
  typeof bridgeGuideOutputSchema
> {
  return {
    name: 'get_bridge_guide',
    title: 'Get Trainingload.ai bridge guide',
    description:
      'Read static guides about training metrics, privacy, workout syntax, memory or delivery limits. No athlete data. Omit topic for the index and workout syntax.',
    inputSchema: bridgeGuideInputSchema,
    outputSchema: bridgeGuideOutputSchema,
    requiredScopes: [],
    execute: async (_context, input) => {
      const requestedTopic: BridgeGuideTopic = input.topic ?? 'workout-dsl';
      const availableTopics = BRIDGE_GUIDE_TOPICS.map((topic) => {
        const uri = RESOURCE_URI_BY_TOPIC[topic];
        const resource = MCP_STATIC_RESOURCES.find((item) => item.uri === uri);
        return {
          topic,
          uri,
          title: resource?.title ?? topic,
          description: resource?.description ?? '',
        };
      });

      const selectedUri = RESOURCE_URI_BY_TOPIC[requestedTopic];
      const selected = MCP_STATIC_RESOURCES.find(
        (item) => item.uri === selectedUri,
      );
      if (!selected) {
        return {
          topic: requestedTopic,
          uri: selectedUri,
          title: requestedTopic,
          markdown: '',
          availableTopics,
        };
      }

      const markdown = input.topic
        ? selected.text
        : `# Trainingload.ai Bridge Guide Index\n\n${availableTopics
            .map((item) => `- \`${item.topic}\`: ${item.description}`)
            .join('\n')}\n\n---\n\n${selected.text}`;

      return {
        topic: requestedTopic,
        uri: selected.uri,
        title: input.topic
          ? selected.title
          : `Bridge guide index & ${selected.title}`,
        markdown,
        availableTopics,
      };
    },
  };
}

export function bridgeGuideDefinitions(): AgentCapabilityDefinition[] {
  return [createBridgeGuideDefinition()];
}

/**
 * Exposes the MCP static guide catalog as a lightweight read-only tool so clients
 * that do not read MCP Resources (extended MCP catalog only)
 * can fetch workout DSL syntax, athlete.md rules, and plan-sync workflows on demand.
 */
@Injectable()
export class BridgeGuideCapabilityProvider implements AgentCapabilityProvider {
  definitions(): AgentCapabilityDefinition[] {
    return bridgeGuideDefinitions();
  }
}

import { aiToolError, buildAiTool, type AiToolDef } from '../tool.types';
import {
  getCoachCatalogSkillByName,
  getCoachSkills,
  listCoachSkillsForPrompt,
} from '../skill.registry';

type Input = {
  name: string;
  reason?: string;
};

type Output = {
  activated: boolean;
  skill?: { name: string; description: string };
  /** What the model should do with this result on its next step. */
  next: string;
  /** Returned only when activation failed, so the model can pick a valid name. */
  availableSkills?: Array<{ name: string; description: string }>;
  reason?: string;
};

const NEXT_AFTER_ACTIVATION = `Guidance and tools for this skill are loaded under "Active skill" on your next step. Continue the athlete's request now and keep the switch out of the reply.`;
const NEXT_WHEN_ALREADY_ACTIVE =
  "This skill was already active; nothing changed. Continue the athlete's request with the current guidance and tools.";
const NEXT_AFTER_REJECTION =
  'No skill was activated and the current guidance and tools are unchanged. Choose an exact name from availableSkills, or continue with a direct tool.';

// Existing stored calls can use aliases; normalize the displayed identity, not
// the caller's arguments. New model calls should use the canonical catalog.
const SKILL_NAMES = getCoachSkills()
  .filter((skill) => skill.catalogVisible !== false)
  .flatMap((skill) => [skill.name, ...(skill.aliases ?? [])]);

export const skillActivateTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'skill.activate',
  description:
    "Make one entry from the Available skills catalog the active skill, replacing the current one. Its guidance and tools arrive on your next step, where you continue the same request without announcing the switch. Call it when the athlete's objective matches an entry that is not active, or when a tool the task needs is not offered under the current skill; simple lookups can call a direct tool instead.",
  cost: 'low',
  searchHint: 'load coaching domain guidance skill',
  maxResultChars: 4_000,
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['name'],
    properties: {
      name: {
        type: 'string',
        enum: SKILL_NAMES,
        description: 'Exact skill name from the Available skills catalog.',
      },
      reason: {
        type: 'string',
        description:
          'Optional short private note on why this skill fits the objective.',
      },
    },
  },
  validateInput: async (_ctx, input) =>
    String(input?.name ?? '').trim()
      ? { ok: true }
      : aiToolError('Missing skill name', 'INVALID_INPUT'),
  execute: async (ctx, input) => {
    const skill = getCoachCatalogSkillByName(input.name);
    if (skill?.name === 'plan-builder') await ctx.planScheduling?.prepareEvidence?.();
    const reason = input.reason?.trim() || undefined;
    if (!skill) {
      return {
        activated: false,
        next: NEXT_AFTER_REJECTION,
        availableSkills: listCoachSkillsForPrompt().map(
          ({ name, description }) => ({ name, description }),
        ),
        reason,
      };
    }
    return {
      activated: true,
      // Both runtimes reload the complete guidance by canonical name next step,
      // so the result carries the identity and a directive, not the catalog.
      skill: { name: skill.name, description: skill.description },
      next:
        ctx.activeSkillName === skill.name
          ? NEXT_WHEN_ALREADY_ACTIVE
          : NEXT_AFTER_ACTIVATION,
      reason,
    };
  },
});

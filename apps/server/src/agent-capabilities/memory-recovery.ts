import { editInput } from './changes/memory-change.contract';
import { settingsMcpTokensUrl } from './auth/mcp-access-token.constants';
import { CapabilityError } from './capability.types';

export function memorySettingsUrl() {
  return new URL('/account/athlete-memory', settingsMcpTokensUrl()).href;
}

export const headingInstructions =
  'No unique editable section is available. Ask the athlete to edit athlete.md on site, add or rename a unique Markdown heading (for example, ## Preferences), and save. Read the new version before proposing a change.';

export function missingSection() {
  return new CapabilityError(
    'MEMORY_SECTION_REQUIRED',
    headingInstructions + ' ' + memorySettingsUrl(),
  );
}

// Recovery is based on the whole document, never a single page of it.
export function hasEditableSection(markdown: string) {
  const counts = new Map<string, number>();
  for (const match of markdown.matchAll(/^[ \t]*#{1,6}[ \t]+(.+?)\r?$/gm)) {
    const name = match[1].trim();
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  for (const [name, count] of counts) {
    if (count === 1 && editInput.shape.sectionId.safeParse(name).success)
      return true;
  }
  return false;
}

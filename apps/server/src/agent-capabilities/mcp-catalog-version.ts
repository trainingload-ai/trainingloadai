import { createHash } from 'node:crypto';
import tasks = require('./mcp-tasks.json');
import { retiredNames } from './retired-writes';

export const acceptedTasks = tasks.filter((t) => t.accepted);
export const MCP_CATALOG_TOOL_NAMES = acceptedTasks.map((t) => t.name);
export const MCP_CAPABILITY_SCHEMA_VERSION = 4;
export const MCP_BRIDGE_CATALOG_VERSION = `v${MCP_CAPABILITY_SCHEMA_VERSION}-${createHash(
  'sha256',
)
  .update(JSON.stringify(acceptedTasks))
  .digest('hex')
  .slice(0, 10)}`;

const names = new Set<string>();
for (const task of tasks) {
  if (
    names.has(task.name) ||
    retiredNames.has(task.name) ||
    !task.issue ||
    !task.input ||
    !task.output ||
    !task.permission ||
    !['common', 'extended'].includes(task.catalog) ||
    task.mutates !== task.name.startsWith('apply_') ||
    task.outputBudgetBytes <= 0
  )
    throw new Error('Invalid MCP task: ' + task.name);
  names.add(task.name);
}
